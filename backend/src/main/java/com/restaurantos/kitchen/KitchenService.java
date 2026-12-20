package com.restaurantos.kitchen;

import com.restaurantos.auth.Ctx;
import com.restaurantos.auth.Perm;
import com.restaurantos.common.ApiException;
import com.restaurantos.orders.Order;
import com.restaurantos.orders.OrderService;
import com.restaurantos.setup.DiningTable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

import static com.restaurantos.kitchen.KitchenTicket.Status.*;

@Service
public class KitchenService {
    private final KitchenTicket.Repo tickets;
    private final KitchenTicketItem.Repo ticketItems;
    private final Order.Repo orders;
    private final DiningTable.Repo tables;
    private final OrderService orderService;

    public KitchenService(KitchenTicket.Repo tickets, KitchenTicketItem.Repo ticketItems, Order.Repo orders, DiningTable.Repo tables, OrderService orderService) {
        this.tickets = tickets;
        this.ticketItems = ticketItems;
        this.orders = orders;
        this.tables = tables;
        this.orderService = orderService;
    }

    public enum Action { ACCEPT, START, READY, SERVE, RECALL }

    public record LineView(String name, int quantity, String notes, boolean cancelled) {}

    public record TicketView(UUID id, long kotNo, Station station, KitchenTicket.Status status, boolean priority, Instant createdAt,
                             Instant acceptedAt, Instant startedAt, Instant readyAt, UUID orderId, long orderNo, String orderType,
                             String tableLabel, String orderNotes, String customerName, List<LineView> items,
                             String channel, String platformOrderRef, int targetMinutes) {}

    @Transactional(readOnly = true)
    public List<TicketView> board(Ctx ctx, Station station) {
        ctx.require(Perm.KITCHEN_OPERATE);
        var list = tickets.board(ctx.outlet(), Instant.now().minus(Duration.ofMinutes(10))).stream()
                .filter(t -> station == null || t.station == station).toList();
        if (list.isEmpty()) return List.of();
        var itemsBy = ticketItems.findByTicketIdIn(list.stream().map(t -> t.id).toList()).stream().collect(Collectors.groupingBy(i -> i.ticketId));
        var orderBy = orders.findAllById(list.stream().map(t -> t.orderId).collect(Collectors.toSet())).stream().collect(Collectors.toMap(o -> o.id, Function.identity()));
        var labels = tables.findAllById(orderBy.values().stream().map(o -> o.tableId).filter(Objects::nonNull).collect(Collectors.toSet()))
                .stream().collect(Collectors.toMap(t -> t.id, t -> t.label));
        return list.stream().map(t -> {
            Order o = orderBy.get(t.orderId);
            return new TicketView(t.id, t.kotNo, t.station, t.status, t.priority, t.createdAt, t.acceptedAt, t.startedAt, t.readyAt,
                    o.id, o.orderNo, o.orderType.name(), labels.get(o.tableId), o.notes, o.customerName,
                    itemsBy.getOrDefault(t.id, List.of()).stream().map(i -> new LineView(i.name, i.quantity, i.notes, i.cancelled)).toList(),
                    o.channel.name(), o.platformOrderRef, t.targetMinutes);
        }).toList();
    }

    @Transactional
    public void act(Ctx ctx, UUID ticketId, Action action) {
        KitchenTicket t = tickets.findByIdAndOutletId(ticketId, ctx.outlet()).orElseThrow(() -> ApiException.notFound("Ticket"));
        // Waiters may mark food served; everything else is kitchen-only.
        if (!(action == Action.SERVE && ctx.can(Perm.ORDER_TAKE))) ctx.require(Perm.KITCHEN_OPERATE);
        apply(t, action);
        Order o = orders.findById(t.orderId).orElseThrow();
        orderService.syncStatus(o, ctx.userId(), "KOT " + t.kotNo + " " + t.status.name().toLowerCase());
        orderService.publish(o, true);
    }

    /** Waiter's "served" button for a whole order. */
    @Transactional
    public void serveOrder(Ctx ctx, UUID orderId) {
        ctx.require(Perm.ORDER_TAKE);
        Order o = orders.findByIdAndOutletId(orderId, ctx.outlet()).orElseThrow(() -> ApiException.notFound("Order"));
        tickets.findByOrderIdOrderByCreatedAt(o.id).stream().filter(t -> t.status == READY).forEach(t -> t.status = SERVED);
        orderService.syncStatus(o, ctx.userId(), "Served");
        orderService.publish(o, true);
    }

    static void apply(KitchenTicket t, Action a) {
        Instant now = Instant.now();
        switch (a) {
            case ACCEPT -> {
                require(t, NEW);
                t.status = ACCEPTED;
                t.acceptedAt = now;
            }
            case START -> {
                require(t, NEW, ACCEPTED);
                if (t.acceptedAt == null) t.acceptedAt = now;
                t.status = PREPARING;
                t.startedAt = now;
            }
            case READY -> {
                require(t, NEW, ACCEPTED, PREPARING);
                if (t.startedAt == null) t.startedAt = now;
                t.status = READY;
                t.readyAt = now;
            }
            case SERVE -> {
                require(t, READY);
                t.status = SERVED;
            }
            case RECALL -> { // undo a mistaken "ready"/"served" tap
                require(t, READY, SERVED);
                t.status = PREPARING;
                t.readyAt = null;
            }
        }
    }

    private static void require(KitchenTicket t, KitchenTicket.Status... allowed) {
        if (!Arrays.asList(allowed).contains(t.status))
            throw ApiException.conflict("KOT " + t.kotNo + " is already " + t.status.name().toLowerCase());
    }
}
