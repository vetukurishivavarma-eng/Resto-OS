package com.restaurantos.orders;

import com.restaurantos.auth.Ctx;
import com.restaurantos.kitchen.KitchenService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api")
public class OrderController {
    private final OrderService orders;
    private final KitchenService kitchen;

    public OrderController(OrderService orders, KitchenService kitchen) {
        this.orders = orders;
        this.kitchen = kitchen;
    }

    public record KotReq(boolean priority) {}
    public record TransferReq(@NotNull UUID tableId) {}
    public record ReasonReq(@Size(max = 200) String reason) {}

    @GetMapping("/floor")
    public List<OrderService.TableView> floor() { return orders.floor(Ctx.get()); }

    @GetMapping("/orders")
    public List<OrderService.OrderView> open() { return orders.open(Ctx.get()); }

    @GetMapping("/orders/history")
    public List<OrderService.OrderView> history(@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date,
                                                @RequestParam(required = false) String q) {
        return orders.history(Ctx.get(), date, q);
    }

    @GetMapping("/orders/{id}")
    public OrderService.OrderView get(@PathVariable UUID id) { return orders.detail(Ctx.get(), id); }

    @PostMapping("/orders")
    public OrderService.OrderView create(@Valid @RequestBody OrderService.CreateReq r,
                                         @RequestHeader(value = "Idempotency-Key", required = false) String key) {
        // The Idempotency-Key header and body field are equivalent; the header wins.
        if (key != null && !key.isBlank())
            r = new OrderService.CreateReq(r.type(), r.tableId(), r.customerName(), r.customerPhone(), r.deliveryAddress(), r.guests(), r.notes(),
                    r.items(), r.sendToKitchen(), r.priority(), key, r.channel(), r.platformOrderRef());
        return orders.create(Ctx.get(), r);
    }

    @PostMapping("/orders/{id}/items")
    public OrderService.OrderView addItems(@PathVariable UUID id, @Valid @RequestBody OrderService.AddItemsReq r) { return orders.addItems(Ctx.get(), id, r); }

    @DeleteMapping("/orders/{id}/items/{itemId}")
    public OrderService.OrderView removeItem(@PathVariable UUID id, @PathVariable UUID itemId, @RequestParam(required = false) String reason) {
        return orders.removeItem(Ctx.get(), id, itemId, reason);
    }

    @PostMapping("/orders/{id}/kot")
    public OrderService.OrderView kot(@PathVariable UUID id, @RequestBody(required = false) KotReq r) {
        return orders.sendToKitchen(Ctx.get(), id, r != null && r.priority());
    }

    @PostMapping("/orders/{id}/transfer")
    public OrderService.OrderView transfer(@PathVariable UUID id, @Valid @RequestBody TransferReq r) { return orders.transfer(Ctx.get(), id, r.tableId()); }

    @PostMapping("/orders/{id}/request-bill")
    public OrderService.OrderView requestBill(@PathVariable UUID id) { return orders.requestBill(Ctx.get(), id); }

    @PostMapping("/orders/{id}/discount")
    public OrderService.OrderView discount(@PathVariable UUID id, @Valid @RequestBody OrderService.DiscountReq r) { return orders.discount(Ctx.get(), id, r); }

    @PostMapping("/orders/{id}/cancel")
    public OrderService.OrderView cancel(@PathVariable UUID id, @Valid @RequestBody ReasonReq r) { return orders.cancel(Ctx.get(), id, r.reason()); }

    @PostMapping("/orders/{id}/served")
    public OrderService.OrderView served(@PathVariable UUID id) {
        kitchen.serveOrder(Ctx.get(), id);
        return orders.detail(Ctx.get(), id);
    }
}
