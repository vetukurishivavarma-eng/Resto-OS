package com.restaurantos.floor;

import com.restaurantos.auth.AppUser;
import com.restaurantos.auth.Ctx;
import com.restaurantos.auth.LoginRateLimiter;
import com.restaurantos.auth.Perm;
import com.restaurantos.auth.Role;
import com.restaurantos.guests.Feedback;
import com.restaurantos.orders.Order;
import com.restaurantos.orders.OrderService;
import com.restaurantos.orders.OrderStatus;
import com.restaurantos.orders.OrderType;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import java.math.BigDecimal;
import java.util.EnumSet;
import com.restaurantos.common.ApiException;
import com.restaurantos.menu.MenuService;
import com.restaurantos.realtime.Live;
import com.restaurantos.setup.DiningTable;
import com.restaurantos.setup.Outlet;
import com.restaurantos.setup.Restaurant;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import java.util.stream.Collectors;

import static com.restaurantos.auth.Perm.ORDER_TAKE;

/**
 * Live floor: guests call a waiter from the table's own page (no login, the table's secret token is the key);
 * a waiter taps the table on the floor map when they reach it. The 2-minute target is judged on screen.
 */
@RestController
@RequestMapping("/api")
public class FloorController {
    private final DiningTable.Repo tables;
    private final TableCall.Repo calls;
    private final Outlet.Repo outlets;
    private final Restaurant.Repo restaurants;
    private final AppUser.Repo users;
    private final MenuService menu;
    private final Live.Publisher live;
    private final LoginRateLimiter limiter;
    private final ZoneId zone;
    private final OrderService orderService;
    private final Order.Repo orders;
    private final Feedback.Repo feedback;
    private final NamedParameterJdbcTemplate db;

    public FloorController(DiningTable.Repo tables, TableCall.Repo calls, Outlet.Repo outlets, Restaurant.Repo restaurants, AppUser.Repo users,
                           MenuService menu, Live.Publisher live, LoginRateLimiter limiter, @Value("${app.timezone}") String zone,
                           OrderService orderService, Order.Repo orders, Feedback.Repo feedback, NamedParameterJdbcTemplate db) {
        this.orderService = orderService; this.orders = orders; this.feedback = feedback; this.db = db;
        this.tables = tables; this.calls = calls; this.outlets = outlets; this.restaurants = restaurants; this.users = users;
        this.menu = menu; this.live = live; this.limiter = limiter; this.zone = ZoneId.of(zone);
    }

    public record CallView(UUID id, UUID tableId, String tableLabel, TableCall.Reason reason, Instant createdAt,
                           Instant arrivedAt, String arrivedBy, Integer responseSeconds) {}
    public record GuestLine(String name, int quantity, BigDecimal lineTotal, boolean sent) {}
    /** The table's running bill as the guest sees it. */
    public record GuestOrder(long orderNo, List<GuestLine> items, BigDecimal total, BigDecimal balance, boolean waitingToConfirm) {}
    public record GuestTable(String restaurant, String outlet, String table, int seats, MenuService.MenuView menu, CallView call, int callLimitSeconds,
                             GuestOrder order, String upiId, UUID feedbackOrderId) {}
    public record GuestOrderReq(@NotEmpty @Size(max = 30) List<OrderService.@Valid LineReq> items, @Size(max = 64) String clientRequestId,
                                @Min(1) @Max(50) Integer guests) {}
    public record FeedbackReq(@Min(1) @Max(5) int rating, @Size(max = 600) String comment) {}
    public record FeedbackResult(String googleReviewUrl) {}
    public record WaiterStat(UUID userId, String name, long calls, long onTime, double avgSeconds) {}
    public record CallReq(@NotNull TableCall.Reason reason) {}

    // ---------- guest (public, by table token) ----------

    @GetMapping("/public/t/{token}")
    @Transactional(readOnly = true)
    public GuestTable guest(@PathVariable String token) {
        DiningTable t = byToken(token);
        var o = outlets.findById(t.outletId).orElseThrow();
        var r = restaurants.findByTenantId(t.tenantId).orElseThrow();
        GuestOrder go = orders.openForTable(t.id).stream().findFirst().map(x -> {
            var v = orderService.detail(guestCtx(t), x.id);
            var lines = v.items().stream().filter(i -> !i.cancelled()).map(i -> new GuestLine(i.name() + (i.variantName() == null ? "" : " (" + i.variantName() + ")"), i.quantity(), i.lineTotal(), i.sentToKitchen())).toList();
            return new GuestOrder(v.orderNo(), lines, v.total(), v.balance(), lines.stream().anyMatch(l -> !l.sent()));
        }).orElse(null);
        // Offer feedback for this table's last bill, paid within 3 hours, if not rated yet.
        UUID fb = orders.findFirstByTableIdAndStatusAndCompletedAtAfterOrderByCompletedAtDesc(t.id, OrderStatus.COMPLETED, Instant.now().minus(Duration.ofHours(3)))
                .filter(x -> go == null && !feedback.existsByOrderId(x.id)).map(x -> x.id).orElse(null);
        return new GuestTable(r.name, o.name, t.label, t.seats, menu.menu(t.tenantId), latest(t), o.waitCallMin * 60, go, o.upiId, fb);
    }

    @PostMapping("/public/t/{token}/call")
    @Transactional
    public CallView call(@PathVariable String token, @RequestBody CallReq r, HttpServletRequest req) {
        limiter.check(req.getRemoteAddr(), "call:" + token); // a bored guest can't spam the floor
        DiningTable t = byToken(token);
        var open = calls.findByTableIdAndArrivedAtIsNull(t.id);
        if (open.isPresent()) return view(open.get(), t.label, null); // already waiting: keep the original clock
        var c = new TableCall();
        c.tenantId = t.tenantId;
        c.outletId = t.outletId;
        c.tableId = t.id;
        c.reason = r.reason() == null ? TableCall.Reason.HELP : r.reason();
        calls.save(c);
        live.send(t.outletId, "calls", null);
        return view(c, t.label, null);
    }

    /**
     * Guest orders from the table. Items go on the table's bill but are NOT sent to the kitchen:
     * a waiter call is raised and the waiter confirms (sends) after checking with the table.
     */
    @PostMapping("/public/t/{token}/order")
    @Transactional
    public GuestTable guestOrder(@PathVariable String token, @Valid @RequestBody GuestOrderReq r, HttpServletRequest req) {
        limiter.check(req.getRemoteAddr(), "order:" + token);
        DiningTable t = byToken(token);
        if (r.items().stream().anyMatch(l -> l.quantity() > 20)) throw ApiException.bad("Up to 20 of one dish per order");
        Ctx g = guestCtx(t);
        var running = orders.openForTable(t.id).stream().findFirst();
        UUID orderId;
        if (running.isPresent()) {
            orderId = orderService.addItems(g, running.get().id, new OrderService.AddItemsReq(r.items(), false, false)).id();
        } else {
            orderId = orderService.create(g, new OrderService.CreateReq(OrderType.DINE_IN, t.id, null, null, null, r.guests(), "Ordered from the table QR",
                    r.items(), false, false, r.clientRequestId() == null ? null : "qr:" + r.clientRequestId(), null, null)).id();
            orders.findById(orderId).ifPresent(o -> o.source = "TABLE_QR");
        }
        if (calls.findByTableIdAndArrivedAtIsNull(t.id).isEmpty()) {
            var c = new TableCall();
            c.tenantId = t.tenantId; c.outletId = t.outletId; c.tableId = t.id; c.reason = TableCall.Reason.ORDER;
            calls.save(c);
        }
        live.send(t.outletId, "calls", orderId);
        return guest(token);
    }

    @PostMapping("/public/t/{token}/feedback")
    @Transactional
    public FeedbackResult leaveFeedback(@PathVariable String token, @Valid @RequestBody FeedbackReq r, HttpServletRequest req) {
        limiter.check(req.getRemoteAddr(), "fb:" + token);
        DiningTable t = byToken(token);
        Order o = orders.findFirstByTableIdAndStatusAndCompletedAtAfterOrderByCompletedAtDesc(t.id, OrderStatus.COMPLETED, Instant.now().minus(Duration.ofHours(3)))
                .orElseThrow(() -> ApiException.bad("There's no recent bill to rate on this table"));
        if (feedback.existsByOrderId(o.id)) throw ApiException.conflict("Thanks, this bill has already been rated");
        var f = new Feedback();
        f.tenantId = o.tenantId; f.outletId = o.outletId; f.orderId = o.id; f.rating = r.rating();
        f.comment = r.comment() == null || r.comment().isBlank() ? null : r.comment().trim();
        feedback.save(f);
        live.send(o.outletId, "feedback", o.id);
        // Happy guests are invited to post publicly; unhappy ones only reach the owner.
        String url = r.rating() >= 4 ? restaurants.findByTenantId(o.tenantId).map(x -> x.googleReviewUrl).orElse(null) : null;
        return new FeedbackResult(url);
    }

    /** Acts on the guest's behalf: may only take orders, for this one outlet. */
    private static Ctx guestCtx(DiningTable t) {
        return new Ctx(null, t.tenantId, "Guest", Role.WAITER, EnumSet.of(Perm.ORDER_TAKE), java.util.Set.of(t.outletId), t.outletId);
    }

    // ---------- staff ----------

    /** Who answers waiter calls, and how fast, over the last N days. */
    @GetMapping("/table-calls/leaderboard")
    @Transactional(readOnly = true)
    public List<WaiterStat> leaderboard(@RequestParam(defaultValue = "7") int days) {
        Ctx ctx = Ctx.get();
        ctx.require(ORDER_TAKE);
        var o = outlets.findById(ctx.outlet()).orElseThrow();
        var p = new MapSqlParameterSource("outlet", ctx.outlet()).addValue("limit", o.waitCallMin * 60)
                .addValue("from", java.sql.Timestamp.from(LocalDate.now(zone).minusDays(Math.max(0, Math.min(days, 90)) - 1L).atStartOfDay(zone).toInstant()));
        return db.query("""
                select u.id, u.name, count(*) n, count(*) filter (where c.response_seconds <= :limit) ok, avg(c.response_seconds) av
                from table_call c join app_user u on u.id = c.arrived_by
                where c.outlet_id = :outlet and c.created_at >= :from and c.response_seconds is not null
                group by u.id, u.name order by count(*) filter (where c.response_seconds <= :limit)::float / count(*) desc, avg(c.response_seconds)""", p,
                (rs, i) -> new WaiterStat(rs.getObject("id", UUID.class), rs.getString("name"), rs.getLong("n"), rs.getLong("ok"), rs.getDouble("av")));
    }

    /** Waiter tapped the middle of the table: they're there. Idempotent. */
    @PostMapping("/tables/{id}/arrive")
    @Transactional
    public CallView arrive(@PathVariable UUID id) {
        Ctx ctx = Ctx.get();
        ctx.require(ORDER_TAKE);
        DiningTable t = tables.findByIdAndOutletId(id, ctx.outlet()).orElseThrow(() -> ApiException.notFound("Table"));
        var c = calls.findByTableIdAndArrivedAtIsNull(t.id).orElse(null);
        if (c == null) return null;
        c.arrivedAt = Instant.now();
        c.arrivedBy = ctx.userId();
        c.responseSeconds = (int) Duration.between(c.createdAt, c.arrivedAt).toSeconds();
        live.send(t.outletId, "calls", null);
        return view(c, t.label, users.findById(ctx.userId()).map(u -> u.name).orElse(null));
    }

    public record ScanResult(UUID tableId, String table, UUID outletId, CallView call) {}

    /**
     * Waiter scans the table's QR (or taps an NFC sticker holding the same link) while logged in:
     * proves they are at the table, and answers any open call. Works for whichever outlet the table is in.
     */
    @PostMapping("/tables/scan/{token}")
    @Transactional
    public ScanResult scanArrive(@PathVariable String token) {
        Ctx ctx = Ctx.get();
        ctx.require(ORDER_TAKE);
        DiningTable t = tables.findByPublicToken(token).filter(x -> x.active && x.tenantId.equals(ctx.tenantId())
                && (ctx.outletIds() == null || ctx.outletIds().contains(x.outletId))).orElseThrow(() -> ApiException.notFound("Table"));
        var c = calls.findByTableIdAndArrivedAtIsNull(t.id).orElse(null);
        CallView v = null;
        if (c != null) {
            c.arrivedAt = Instant.now();
            c.arrivedBy = ctx.userId();
            c.responseSeconds = (int) Duration.between(c.createdAt, c.arrivedAt).toSeconds();
            live.send(t.outletId, "calls", null);
            v = view(c, t.label, users.findById(ctx.userId()).map(u -> u.name).orElse(null));
        }
        return new ScanResult(t.id, t.label, t.outletId, v);
    }

    /** Today's calls for this outlet, newest first: open ones drive the map, the rest the response stats. */
    @GetMapping("/table-calls/today")
    @Transactional(readOnly = true)
    public List<CallView> today() {
        Ctx ctx = Ctx.get();
        ctx.require(ORDER_TAKE);
        var list = calls.findByOutletIdAndCreatedAtGreaterThanEqualOrderByCreatedAtDesc(ctx.outlet(), LocalDate.now(zone).atStartOfDay(zone).toInstant());
        var labels = tables.findAllById(list.stream().map(c -> c.tableId).collect(Collectors.toSet())).stream().collect(Collectors.toMap(t -> t.id, t -> t.label));
        var names = users.findAllById(list.stream().map(c -> c.arrivedBy).filter(Objects::nonNull).collect(Collectors.toSet())).stream().collect(Collectors.toMap(u -> u.id, u -> u.name));
        return list.stream().map(c -> view(c, labels.get(c.tableId), names.get(c.arrivedBy))).toList();
    }

    private DiningTable byToken(String token) {
        return tables.findByPublicToken(token).filter(t -> t.active).orElseThrow(() -> ApiException.notFound("Table"));
    }

    /** The guest page shows the waiting call, or the last answered one for a minute ("waiter is here"). */
    private CallView latest(DiningTable t) {
        var open = calls.findByTableIdAndArrivedAtIsNull(t.id);
        if (open.isPresent()) return view(open.get(), t.label, null);
        return calls.findFirstByTableIdOrderByCreatedAtDesc(t.id)
                .filter(c -> c.arrivedAt != null && c.arrivedAt.isAfter(Instant.now().minusSeconds(60)))
                .map(c -> view(c, t.label, null)).orElse(null);
    }

    private static CallView view(TableCall c, String label, String by) {
        return new CallView(c.id, c.tableId, label, c.reason, c.createdAt, c.arrivedAt, by, c.responseSeconds);
    }
}
