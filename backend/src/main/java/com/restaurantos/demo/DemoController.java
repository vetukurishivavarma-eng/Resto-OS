package com.restaurantos.demo;

import com.restaurantos.auth.AppUser;
import com.restaurantos.auth.Ctx;
import com.restaurantos.auth.LoginRateLimiter;
import com.restaurantos.auth.Perm;
import com.restaurantos.common.ApiException;
import com.restaurantos.floor.TableCall;
import com.restaurantos.kitchen.KitchenService;
import com.restaurantos.menu.MenuService;
import com.restaurantos.orders.Order;
import com.restaurantos.orders.OrderService;
import com.restaurantos.orders.OrderType;
import com.restaurantos.realtime.Live;
import com.restaurantos.setup.DiningTable;
import jakarta.persistence.*;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.security.MessageDigest;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;

/** Sales tools: a "rush" that brings the demo restaurant's floor to life, and "book a demo" requests from the landing page. */
@RestController
@RequestMapping("/api")
public class DemoController {

    @Entity
    @Table(name = "demo_request")
    public static class DemoRequest {
        @Id @GeneratedValue(strategy = GenerationType.UUID) public UUID id;
        public String name;
        public String restaurant;
        public String phone;
        public String city;
        public Integer outlets;
        public String message;
        public Instant createdAt = Instant.now();

        public interface Repo extends JpaRepository<DemoRequest, UUID> {
            List<DemoRequest> findTop200ByOrderByCreatedAtDesc();
        }
    }

    public record DemoReq(@NotBlank @Size(max = 120) String name, @NotBlank @Size(max = 160) String restaurant,
                          @NotBlank @Pattern(regexp = "^[+0-9 ]{10,16}$", message = "Enter a valid phone number") String phone,
                          @Size(max = 80) String city, @Min(1) @Max(500) Integer outlets, @Size(max = 600) String message) {}
    public record RushResult(int seated, int calls) {}

    private final AppUser.Repo users;
    private final DiningTable.Repo tables;
    private final TableCall.Repo calls;
    private final Order.Repo orders;
    private final OrderService orderService;
    private final KitchenService kitchen;
    private final MenuService menu;
    private final Live.Publisher live;
    private final JdbcTemplate jdbc;
    private final DemoRequest.Repo requests;
    private final LoginRateLimiter limiter;
    private final String adminKey;

    public DemoController(AppUser.Repo users, DiningTable.Repo tables, TableCall.Repo calls, Order.Repo orders, OrderService orderService,
                          KitchenService kitchen, MenuService menu, Live.Publisher live, JdbcTemplate jdbc, DemoRequest.Repo requests,
                          LoginRateLimiter limiter, @Value("${app.platform-admin-key:}") String adminKey) {
        this.users = users; this.tables = tables; this.calls = calls; this.orders = orders; this.orderService = orderService;
        this.kitchen = kitchen; this.menu = menu; this.live = live; this.jdbc = jdbc; this.requests = requests; this.limiter = limiter;
        this.adminKey = adminKey;
    }

    /**
     * Demo restaurant only: seats guests on free tables and creates the situations the floor map shows
     * (food late, food waiting to be served, bill asked, guests calling, a QR order to confirm).
     */
    @PostMapping("/demo/rush")
    @Transactional
    public RushResult rush() {
        Ctx ctx = Ctx.get();
        ctx.require(Perm.SETUP_MANAGE);
        UUID demoTenant = users.findByUsernameIgnoreCase("demo.owner").map(u -> u.tenantId).orElse(null);
        if (!ctx.tenantId().equals(demoTenant)) throw ApiException.notFound("Demo");
        var dishes = menu.menu(ctx.tenantId()).items().stream().filter(i -> i.available() && i.variants().isEmpty() && i.addOns().isEmpty()).toList();
        var free = new ArrayList<>(tables.findByOutletIdAndActiveTrueOrderBySortOrderAscLabelAsc(ctx.outlet()).stream()
                .filter(t -> orders.openForTable(t.id).isEmpty() && calls.findByTableIdAndArrivedAtIsNull(t.id).isEmpty()).toList());
        if (dishes.isEmpty() || free.size() < 2) throw ApiException.conflict("The floor is already full. Settle a few bills first.");
        Random rnd = new Random();
        Collections.shuffle(free, rnd);
        int seated = 0, rang = 0;
        // scenario per table: minutes ago the KOT went, then what happened
        String[] plan = {"COOKING_LATE", "READY_UNSERVED", "BILL", "COOKING", "CALL_LATE", "CALL", "QR_ORDER", "COOKING"};
        for (int i = 0; i < Math.min(plan.length, free.size()); i++) {
            DiningTable t = free.get(i);
            String s = plan[i];
            if (s.startsWith("CALL")) {
                var c = new TableCall();
                c.tenantId = t.tenantId; c.outletId = t.outletId; c.tableId = t.id;
                c.reason = s.equals("CALL_LATE") ? TableCall.Reason.HELP : TableCall.Reason.ORDER;
                calls.save(c);
                calls.flush();
                if (s.equals("CALL_LATE")) jdbc.update("update table_call set created_at = now() - interval '200 seconds' where id = ?", c.id);
                rang++;
                continue;
            }
            var lines = new ArrayList<OrderService.LineReq>();
            for (int k = 0; k < 2 + rnd.nextInt(3); k++)
                lines.add(new OrderService.LineReq(dishes.get(rnd.nextInt(dishes.size())).id(), null, List.of(), 1 + rnd.nextInt(2), null));
            int guests = Math.max(1, Math.min(t.seats, 2 + rnd.nextInt(3)));
            boolean send = !s.equals("QR_ORDER");
            var o = orderService.create(ctx, new OrderService.CreateReq(OrderType.DINE_IN, t.id, null, null, null, guests, null, lines, send, false, null, null, null));
            seated++;
            switch (s) {
                case "COOKING_LATE" -> jdbc.update("update kitchen_ticket set created_at = now() - interval '34 minutes' where order_id = ?", o.id());
                case "COOKING" -> jdbc.update("update kitchen_ticket set created_at = now() - (? || ' minutes')::interval where order_id = ?", String.valueOf(2 + rnd.nextInt(8)), o.id());
                case "READY_UNSERVED" -> {
                    orderService.detail(ctx, o.id()).tickets().forEach(k -> kitchen.act(ctx, k.id(), KitchenService.Action.READY));
                    jdbc.update("update kitchen_ticket set created_at = now() - interval '22 minutes', ready_at = now() - interval '4 minutes' where order_id = ?", o.id());
                }
                case "BILL" -> {
                    orderService.detail(ctx, o.id()).tickets().forEach(k -> kitchen.act(ctx, k.id(), KitchenService.Action.READY));
                    kitchen.serveOrder(ctx, o.id());
                    orderService.requestBill(ctx, o.id());
                    jdbc.update("update orders set bill_requested_at = now() - interval '7 minutes', created_at = now() - interval '55 minutes' where id = ?", o.id());
                }
                case "QR_ORDER" -> {
                    jdbc.update("update orders set source = 'TABLE_QR' where id = ?", o.id());
                    var c = new TableCall();
                    c.tenantId = t.tenantId; c.outletId = t.outletId; c.tableId = t.id; c.reason = TableCall.Reason.ORDER;
                    calls.save(c);
                    rang++;
                }
                default -> {}
            }
            if (!s.equals("BILL")) jdbc.update("update orders set created_at = now() - (? || ' minutes')::interval where id = ?", String.valueOf(10 + rnd.nextInt(50)), o.id());
        }
        live.send(ctx.outlet(), "calls", null);
        live.send(ctx.outlet(), "orders", null);
        return new RushResult(seated, rang);
    }

    @PostMapping("/public/demo-request")
    @Transactional
    public Map<String, Boolean> requestDemo(@Valid @RequestBody DemoReq r, HttpServletRequest req) {
        limiter.check(req.getRemoteAddr(), "demo-request");
        var d = new DemoRequest();
        d.name = r.name().trim(); d.restaurant = r.restaurant().trim(); d.phone = r.phone().trim();
        d.city = r.city() == null || r.city().isBlank() ? null : r.city().trim();
        d.outlets = r.outlets();
        d.message = r.message() == null || r.message().isBlank() ? null : r.message().trim();
        requests.save(d);
        return Map.of("ok", true);
    }

    /** For whoever runs RestoOS: the leads. Needs PLATFORM_ADMIN_KEY; off when it isn't set. */
    @GetMapping("/platform/demo-requests")
    public List<DemoRequest> leads(@RequestHeader(value = "X-Admin-Key", required = false) String key) {
        if (adminKey.isBlank() || key == null || !MessageDigest.isEqual(adminKey.getBytes(StandardCharsets.UTF_8), key.getBytes(StandardCharsets.UTF_8)))
            throw new ApiException(HttpStatus.NOT_FOUND, "NOT_FOUND", "Not found");
        return requests.findTop200ByOrderByCreatedAtDesc();
    }
}
