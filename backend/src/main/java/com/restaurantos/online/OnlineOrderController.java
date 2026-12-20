package com.restaurantos.online;

import com.restaurantos.auth.Ctx;
import com.restaurantos.auth.LoginRateLimiter;
import com.restaurantos.auth.Perm;
import com.restaurantos.auth.Role;
import com.restaurantos.common.ApiException;
import com.restaurantos.menu.MenuService;
import com.restaurantos.orders.Order;
import com.restaurantos.orders.OrderService;
import com.restaurantos.orders.OrderStatus;
import com.restaurantos.orders.OrderType;
import com.restaurantos.setup.Outlet;
import com.restaurantos.setup.Restaurant;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.EnumSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/**
 * The restaurant's own ordering page (no Swiggy/Zomato commission). Orders arrive on the POS as
 * "not sent" so the counter confirms them before the kitchen starts. Public: the outlet's secret token is the key.
 */
@RestController
@RequestMapping("/api/public/o")
public class OnlineOrderController {
    private final Outlet.Repo outlets;
    private final Restaurant.Repo restaurants;
    private final MenuService menu;
    private final OrderService orderService;
    private final Order.Repo orders;
    private final LoginRateLimiter limiter;
    private final ZoneId zone;

    public OnlineOrderController(Outlet.Repo outlets, Restaurant.Repo restaurants, MenuService menu, OrderService orderService, Order.Repo orders,
                                 LoginRateLimiter limiter, @org.springframework.beans.factory.annotation.Value("${app.timezone}") String zone) {
        this.outlets = outlets; this.restaurants = restaurants; this.menu = menu; this.orderService = orderService; this.orders = orders;
        this.limiter = limiter; this.zone = ZoneId.of(zone);
    }

    public record Shop(String restaurant, String outlet, String address, String phone, boolean open, String closedReason, String upiId, MenuService.MenuView menu) {}
    public record PlaceReq(@NotNull OrderType type, @NotBlank @Size(max = 120) String name,
                           @NotBlank @Pattern(regexp = "^[+0-9 ]{10,16}$", message = "Enter a valid phone number") String phone,
                           @Size(max = 400) String address, @Size(max = 300) String notes,
                           @NotEmpty @Size(max = 30) List<OrderService.@Valid LineReq> items, @NotBlank @Size(max = 64) String clientRequestId) {}
    public record Tracking(UUID id, long orderNo, String status, String type, BigDecimal total, String upiId, String restaurant) {}

    @GetMapping("/{token}")
    @Transactional(readOnly = true)
    public Shop shop(@PathVariable String token) {
        Outlet o = byToken(token);
        var r = restaurants.findByTenantId(o.tenantId).orElseThrow();
        String closed = closedReason(o);
        return new Shop(r.name, o.name, o.address, o.phone, closed == null, closed, o.upiId, menu.menu(o.tenantId));
    }

    @PostMapping("/{token}/order")
    @Transactional
    public Tracking place(@PathVariable String token, @Valid @RequestBody PlaceReq r, HttpServletRequest req) {
        limiter.check(req.getRemoteAddr(), "online:" + token);
        Outlet o = byToken(token);
        String closed = closedReason(o);
        if (closed != null) throw ApiException.conflict(closed);
        if (r.type() == OrderType.DINE_IN) throw ApiException.bad("Choose pickup or delivery");
        if (r.type() == OrderType.DELIVERY && (r.address() == null || r.address().isBlank())) throw ApiException.bad("Enter the delivery address");
        if (r.items().stream().anyMatch(l -> l.quantity() > 20)) throw ApiException.bad("Up to 20 of one dish per order");
        Ctx g = new Ctx(null, o.tenantId, "Online", Role.WAITER, EnumSet.of(Perm.ORDER_TAKE), Set.of(o.id), o.id);
        var v = orderService.create(g, new OrderService.CreateReq(r.type(), null, r.name().trim(), r.phone().trim(), r.address(), null,
                r.notes() == null || r.notes().isBlank() ? "Online order" : "Online order: " + r.notes().trim(),
                r.items(), false, false, "online:" + r.clientRequestId(), null, null));
        orders.findById(v.id()).ifPresent(x -> x.source = "ONLINE");
        return track(token, v.id());
    }

    @GetMapping("/{token}/order/{id}")
    @Transactional(readOnly = true)
    public Tracking track(@PathVariable String token, @PathVariable UUID id) {
        Outlet o = byToken(token);
        Order x = orders.findByIdAndOutletId(id, o.id).filter(y -> "ONLINE".equals(y.source)).orElseThrow(() -> ApiException.notFound("Order"));
        String status = x.status == OrderStatus.CREATED ? "RECEIVED" : x.status == OrderStatus.READY ? "READY" : x.status.name();
        return new Tracking(x.id, x.orderNo, status, x.orderType.name(), x.total, o.upiId, restaurants.findByTenantId(o.tenantId).map(r -> r.name).orElse(""));
    }

    private Outlet byToken(String token) {
        return outlets.findByPublicToken(token).filter(o -> o.active && o.onlineOrdering).orElseThrow(() -> ApiException.notFound("Shop"));
    }

    private String closedReason(Outlet o) {
        if (o.opensAt == null || o.closesAt == null) return null;
        LocalTime now = LocalTime.now(zone);
        boolean open = o.opensAt.isBefore(o.closesAt) ? !now.isBefore(o.opensAt) && now.isBefore(o.closesAt) : !now.isBefore(o.opensAt) || now.isBefore(o.closesAt);
        return open ? null : "Closed now. Opens at " + o.opensAt;
    }
}
