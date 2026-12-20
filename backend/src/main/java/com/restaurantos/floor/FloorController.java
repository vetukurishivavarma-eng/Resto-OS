package com.restaurantos.floor;

import com.restaurantos.auth.AppUser;
import com.restaurantos.auth.Ctx;
import com.restaurantos.auth.LoginRateLimiter;
import com.restaurantos.common.ApiException;
import com.restaurantos.menu.MenuService;
import com.restaurantos.realtime.Live;
import com.restaurantos.setup.DiningTable;
import com.restaurantos.setup.Outlet;
import com.restaurantos.setup.Restaurant;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.constraints.NotNull;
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

    public FloorController(DiningTable.Repo tables, TableCall.Repo calls, Outlet.Repo outlets, Restaurant.Repo restaurants, AppUser.Repo users,
                           MenuService menu, Live.Publisher live, LoginRateLimiter limiter, @Value("${app.timezone}") String zone) {
        this.tables = tables; this.calls = calls; this.outlets = outlets; this.restaurants = restaurants; this.users = users;
        this.menu = menu; this.live = live; this.limiter = limiter; this.zone = ZoneId.of(zone);
    }

    public record CallView(UUID id, UUID tableId, String tableLabel, TableCall.Reason reason, Instant createdAt,
                           Instant arrivedAt, String arrivedBy, Integer responseSeconds) {}
    public record GuestTable(String restaurant, String outlet, String table, int seats, MenuService.MenuView menu, CallView call, int callLimitSeconds) {}
    public record CallReq(@NotNull TableCall.Reason reason) {}

    // ---------- guest (public, by table token) ----------

    @GetMapping("/public/t/{token}")
    @Transactional(readOnly = true)
    public GuestTable guest(@PathVariable String token) {
        DiningTable t = byToken(token);
        var o = outlets.findById(t.outletId).orElseThrow();
        var r = restaurants.findByTenantId(t.tenantId).orElseThrow();
        return new GuestTable(r.name, o.name, t.label, t.seats, menu.menu(t.tenantId), latest(t), o.waitCallMin * 60);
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

    // ---------- staff ----------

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
