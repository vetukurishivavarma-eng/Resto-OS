package com.restaurantos.orders;

import com.restaurantos.audit.AuditLog;
import com.restaurantos.inventory.InventoryService;
import com.restaurantos.auth.AppUser;
import com.restaurantos.auth.Ctx;
import com.restaurantos.billing.BillCalculator;
import com.restaurantos.billing.Invoice;
import com.restaurantos.billing.Payment;
import com.restaurantos.billing.Refund;
import com.restaurantos.common.ApiException;
import com.restaurantos.kitchen.KitchenTicket;
import com.restaurantos.kitchen.KitchenTicketItem;
import com.restaurantos.kitchen.Station;
import com.restaurantos.menu.AddOn;
import com.restaurantos.menu.MenuItem;
import com.restaurantos.menu.MenuVariant;
import com.restaurantos.realtime.Live;
import com.restaurantos.setup.DiningTable;
import com.restaurantos.setup.Outlet;
import com.restaurantos.setup.TaxConfiguration;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

import static com.restaurantos.auth.Perm.*;

@Service
public class OrderService {
    private final Order.Repo orders;
    private final OrderItem.Repo items;
    private final OrderStatusHistory.Repo history;
    private final KitchenTicket.Repo tickets;
    private final KitchenTicketItem.Repo ticketItems;
    private final DiningTable.Repo tables;
    private final Outlet.Repo outlets;
    private final MenuItem.Repo menuItems;
    private final MenuVariant.Repo variants;
    private final AddOn.Repo addOns;
    private final TaxConfiguration.Repo taxes;
    private final Invoice.Repo invoices;
    private final Payment.Repo payments;
    private final Refund.Repo refunds;
    private final AppUser.Repo users;
    private final Live.Publisher live;
    private final AuditLog.Audit audit;
    private final InventoryService inventory;
    private final ZoneId zone;

    public OrderService(Order.Repo orders, OrderItem.Repo items, OrderStatusHistory.Repo history, KitchenTicket.Repo tickets,
                        KitchenTicketItem.Repo ticketItems, DiningTable.Repo tables, Outlet.Repo outlets, MenuItem.Repo menuItems,
                        MenuVariant.Repo variants, AddOn.Repo addOns, TaxConfiguration.Repo taxes, Invoice.Repo invoices,
                        Payment.Repo payments, Refund.Repo refunds, AppUser.Repo users, Live.Publisher live, AuditLog.Audit audit,
                        InventoryService inventory, @Value("${app.timezone}") String zone) {
        this.inventory = inventory;
        this.orders = orders;
        this.items = items;
        this.history = history;
        this.tickets = tickets;
        this.ticketItems = ticketItems;
        this.tables = tables;
        this.outlets = outlets;
        this.menuItems = menuItems;
        this.variants = variants;
        this.addOns = addOns;
        this.taxes = taxes;
        this.invoices = invoices;
        this.payments = payments;
        this.refunds = refunds;
        this.users = users;
        this.live = live;
        this.audit = audit;
        this.zone = ZoneId.of(zone);
    }

    // ---------- requests ----------

    public record LineReq(@NotNull UUID menuItemId, UUID variantId, List<UUID> addOnIds,
                          @Min(1) @Max(99) int quantity, @Size(max = 200) String notes) {}

    public record CreateReq(@NotNull OrderType type, UUID tableId, @Size(max = 120) String customerName, @Size(max = 20) String customerPhone,
                            @Size(max = 400) String deliveryAddress, @Min(1) @Max(99) Integer guests, @Size(max = 400) String notes,
                            @NotEmpty List<@Valid LineReq> items, boolean sendToKitchen, boolean priority, @Size(max = 64) String clientRequestId,
                            Channel channel, @Size(max = 40) String platformOrderRef) {}

    public record AddItemsReq(@NotEmpty List<@Valid LineReq> items, boolean sendToKitchen, boolean priority) {}

    public record DiscountReq(@Pattern(regexp = "PERCENT|FLAT") String type, @PositiveOrZero @Digits(integer = 8, fraction = 2) BigDecimal value,
                              @Size(max = 200) String reason) {}

    // ---------- views ----------

    public record ItemView(UUID id, UUID menuItemId, String name, String variantName, String addonsLabel, BigDecimal unitPrice, int quantity,
                           BigDecimal lineTotal, String notes, Station station, boolean sentToKitchen, boolean cancelled, String kitchenStatus) {}

    public record TicketSummary(UUID id, long kotNo, Station station, KitchenTicket.Status status, Instant createdAt) {}

    public record PaymentView(UUID id, Payment.Method method, BigDecimal amount, BigDecimal tendered, BigDecimal changeGiven, String reference, Instant createdAt) {}

    public record RefundView(UUID id, Payment.Method method, BigDecimal amount, String reason, Instant createdAt) {}

    public record HistoryView(OrderStatus fromStatus, OrderStatus toStatus, String by, String note, Instant at) {}

    public record OrderView(UUID id, long orderNo, OrderType orderType, Channel channel, String platformOrderRef, BigDecimal commissionPct, String source,
                            UUID tableId, String tableLabel, OrderStatus status,
                            String customerName, String customerPhone, String deliveryAddress, Integer guests, String notes, boolean billRequested,
                            String discountType, BigDecimal discountValue, String discountReason,
                            BigDecimal subtotal, BigDecimal discountAmount, BigDecimal serviceCharge, BigDecimal taxTotal, BigDecimal roundOff,
                            BigDecimal total, BigDecimal paidTotal, BigDecimal refundedTotal, BigDecimal balance, String paymentStatus,
                            String invoiceNo, Instant createdAt, Instant completedAt, String createdByName,
                            List<ItemView> items, List<TicketSummary> tickets,
                            List<PaymentView> payments, List<RefundView> refunds, List<HistoryView> history) {}

    public record TableView(UUID id, String label, int seats, UUID areaId, String state, UUID orderId, Long orderNo, OrderStatus orderStatus,
                            BigDecimal total, Integer guests, Instant since, int readyTickets,
                            /** What the guests are waiting on right now (ORDER, FOOD, SERVE, BILL) and since when; null while they eat. */
                            String waitingFor, Instant waitingSince, UUID waiterId, String waiterName, String source) {}

    // ---------- commands ----------

    @Transactional
    public OrderView create(Ctx ctx, CreateReq r) {
        ctx.require(ORDER_TAKE);
        UUID outletId = ctx.outlet();
        if (r.clientRequestId() != null && !r.clientRequestId().isBlank()) {
            var existing = orders.findByTenantIdAndClientRequestId(ctx.tenantId(), r.clientRequestId());
            if (existing.isPresent()) {
                if (!existing.get().outletId.equals(outletId)) throw ApiException.conflict("Request id already used");
                return detail(ctx, existing.get().id); // retried request: same order, nothing created twice
            }
        }
        Outlet outlet = outlets.lock(outletId); // serialises numbering + table checks for this outlet
        if (r.type() == OrderType.DINE_IN) {
            if (r.tableId() == null) throw ApiException.bad("Choose a table");
            var t = tables.findByIdAndOutletId(r.tableId(), outletId).filter(x -> x.active).orElseThrow(() -> ApiException.notFound("Table"));
            if (!orders.openForTable(t.id).isEmpty()) throw ApiException.conflict("Table " + t.label + " already has a running order. Add items to it instead.");
        } else if (r.tableId() != null) {
            throw ApiException.bad("Only dine-in orders have a table");
        }
        Channel channel = r.channel() == null ? Channel.DIRECT : r.channel();
        String ref = trim(r.platformOrderRef());
        if (channel != Channel.DIRECT) {
            if (r.type() != OrderType.DELIVERY) throw ApiException.bad("Swiggy and Zomato orders are delivery orders");
            if (ref == null) throw ApiException.bad("Enter the " + label(channel) + " order ID");
            if (orders.existsByOutletIdAndChannelAndPlatformOrderRefIgnoreCase(outletId, channel, ref))
                throw ApiException.conflict(label(channel) + " order " + ref + " is already entered");
        } else ref = null;
        var o = new Order();
        o.tenantId = ctx.tenantId();
        o.outletId = outletId;
        o.orderNo = outlet.nextOrderNo++;
        o.orderType = r.type();
        o.tableId = r.tableId();
        o.channel = channel;
        o.platformOrderRef = ref;
        o.commissionPct = channel == Channel.SWIGGY ? outlet.swiggyCommissionPct : channel == Channel.ZOMATO ? outlet.zomatoCommissionPct : BigDecimal.ZERO;
        o.customerName = trim(r.customerName());
        o.customerPhone = trim(r.customerPhone());
        o.deliveryAddress = trim(r.deliveryAddress());
        o.guests = r.guests();
        o.notes = trim(r.notes());
        o.clientRequestId = trim(r.clientRequestId());
        o.createdBy = ctx.userId();
        orders.save(o);
        record(o, null, OrderStatus.CREATED, ctx.userId(), null);
        addLines(ctx, o, r.items());
        if (r.sendToKitchen()) sendKot(ctx, o, r.priority(), outlet);
        recalc(o);
        publish(o, true);
        return detail(ctx, o.id);
    }

    @Transactional
    public OrderView addItems(Ctx ctx, UUID orderId, AddItemsReq r) {
        ctx.require(ORDER_TAKE);
        Order o = openOrder(ctx, orderId);
        addLines(ctx, o, r.items());
        if (r.sendToKitchen()) sendKot(ctx, o, r.priority(), outlets.lock(o.outletId));
        recalc(o);
        publish(o, true);
        return detail(ctx, o.id);
    }

    @Transactional
    public OrderView sendToKitchen(Ctx ctx, UUID orderId, boolean priority) {
        ctx.require(ORDER_TAKE);
        Order o = openOrder(ctx, orderId);
        sendKot(ctx, o, priority, outlets.lock(o.outletId));
        publish(o, true);
        return detail(ctx, o.id);
    }

    @Transactional
    public OrderView removeItem(Ctx ctx, UUID orderId, UUID itemId, String reason) {
        ctx.require(ORDER_TAKE);
        Order o = openOrder(ctx, orderId);
        OrderItem it = items.findByIdAndOrderId(itemId, o.id).filter(x -> !x.cancelled).orElseThrow(() -> ApiException.notFound("Item"));
        boolean billed = invoices.findByOrderId(o.id).isPresent();
        if (it.sentToKitchen) ctx.require(ORDER_ITEM_REMOVE);
        if (billed) ctx.require(BILL_EDIT);
        if (it.sentToKitchen && (reason == null || reason.isBlank())) throw ApiException.bad("Say why this item is being removed");
        it.cancelled = true;
        it.cancelReason = trim(reason);
        for (var ti : ticketItems.findByOrderItemId(it.id)) {
            ti.cancelled = true;
            var siblings = ticketItems.findByTicketId(ti.ticketId);
            if (siblings.stream().allMatch(s -> s.cancelled || s.id.equals(ti.id)))
                tickets.findById(ti.ticketId).ifPresent(t -> t.status = KitchenTicket.Status.CANCELLED);
        }
        items.flush();
        recalc(o);
        if (o.total.compareTo(o.paidTotal) < 0) throw ApiException.conflict("Payments already exceed the new total. Refund first.");
        syncStatus(o, ctx.userId(), "Item removed");
        if (it.sentToKitchen || billed)
            audit.log(ctx, billed ? "BILL_ITEM_REMOVED" : "KOT_ITEM_REMOVED", "Order", o.id,
                    "#" + o.orderNo + ": " + it.quantity + " x " + it.displayName() + " — " + it.cancelReason);
        publish(o, true);
        return detail(ctx, o.id);
    }

    @Transactional
    public OrderView transfer(Ctx ctx, UUID orderId, UUID tableId) {
        ctx.require(TABLE_TRANSFER);
        Order o = openOrder(ctx, orderId);
        if (o.orderType != OrderType.DINE_IN) throw ApiException.bad("Only dine-in orders can move tables");
        outlets.lock(o.outletId);
        var t = tables.findByIdAndOutletId(tableId, o.outletId).filter(x -> x.active).orElseThrow(() -> ApiException.notFound("Table"));
        if (!orders.openForTable(t.id).isEmpty()) throw ApiException.conflict("Table " + t.label + " is occupied");
        String from = tables.findById(o.tableId).map(x -> x.label).orElse("?");
        o.tableId = t.id;
        audit.log(ctx, "TABLE_TRANSFER", "Order", o.id, "#" + o.orderNo + ": " + from + " -> " + t.label);
        publish(o, false);
        return detail(ctx, o.id);
    }

    @Transactional
    public OrderView requestBill(Ctx ctx, UUID orderId) {
        ctx.require(ORDER_TAKE);
        Order o = openOrder(ctx, orderId);
        if (!o.billRequested) o.billRequestedAt = Instant.now();
        o.billRequested = true;
        publish(o, false);
        return detail(ctx, o.id);
    }

    @Transactional
    public OrderView discount(Ctx ctx, UUID orderId, DiscountReq r) {
        ctx.require(DISCOUNT_APPLY);
        Order o = openOrder(ctx, orderId);
        if (o.paidTotal.signum() > 0) throw ApiException.conflict("Payments are already recorded on this bill");
        boolean remove = r.type() == null || r.value() == null || r.value().signum() == 0;
        if (!remove && "PERCENT".equals(r.type()) && r.value().compareTo(BigDecimal.valueOf(100)) > 0) throw ApiException.bad("Discount can't be more than 100%");
        if (!remove && (r.reason() == null || r.reason().isBlank())) throw ApiException.bad("Add a reason for the discount");
        o.discountType = remove ? null : r.type();
        o.discountValue = remove ? BigDecimal.ZERO : r.value();
        o.discountReason = remove ? null : r.reason().trim();
        recalc(o);
        audit.log(ctx, remove ? "DISCOUNT_REMOVED" : "DISCOUNT_APPLIED", "Order", o.id,
                "#" + o.orderNo + (remove ? "" : ": " + r.value() + ("PERCENT".equals(r.type()) ? "%" : " flat") + " = " + o.discountAmount + " — " + o.discountReason));
        publish(o, false);
        return detail(ctx, o.id);
    }

    @Transactional
    public OrderView cancel(Ctx ctx, UUID orderId, String reason) {
        ctx.require(ORDER_TAKE);
        Order o = openOrder(ctx, orderId);
        var lines = items.findByOrderIdOrderByCreatedAt(o.id);
        boolean kitchenSaw = lines.stream().anyMatch(i -> i.sentToKitchen && !i.cancelled);
        if (kitchenSaw || invoices.findByOrderId(o.id).isPresent()) ctx.require(ORDER_CANCEL);
        if (o.paidTotal.signum() > 0) throw ApiException.conflict("Refund the recorded payments before cancelling");
        if (reason == null || reason.isBlank()) throw ApiException.bad("Say why the order is cancelled");
        for (var t : tickets.findByOrderIdOrderByCreatedAt(o.id))
            if (t.status != KitchenTicket.Status.SERVED) t.status = KitchenTicket.Status.CANCELLED;
        transition(o, OrderStatus.CANCELLED, ctx.userId(), reason.trim());
        audit.log(ctx, "ORDER_CANCELLED", "Order", o.id, "#" + o.orderNo + " total " + o.total + " — " + reason.trim());
        publish(o, true);
        return detail(ctx, o.id);
    }

    // ---------- shared with kitchen + billing ----------

    /** Order status follows its kitchen tickets while the order is open. */
    public void syncStatus(Order o, UUID userId, String note) {
        if (!o.status.open()) return;
        var live = tickets.findByOrderIdOrderByCreatedAt(o.id).stream().filter(t -> t.status != KitchenTicket.Status.CANCELLED).toList();
        OrderStatus target;
        if (live.isEmpty()) target = OrderStatus.CREATED;
        else if (live.stream().allMatch(t -> t.status == KitchenTicket.Status.READY || t.status == KitchenTicket.Status.SERVED)) target = OrderStatus.READY;
        else if (live.stream().anyMatch(t -> t.status.ordinal() >= KitchenTicket.Status.PREPARING.ordinal())) target = OrderStatus.PREPARING;
        else target = OrderStatus.CONFIRMED;
        if (target != o.status) transition(o, target, userId, note);
    }

    public void transition(Order o, OrderStatus to, UUID userId, String note) {
        OrderStatus from = o.status;
        o.status = to;
        if (to == OrderStatus.COMPLETED) o.completedAt = Instant.now();
        orders.save(o);
        record(o, from, to, userId, note);
        if (to == OrderStatus.COMPLETED) inventory.consumeForOrder(o.tenantId, o.outletId, o.id, userId); // once per order, see uq_consumption_once
    }

    public BillCalculator.Totals recalc(Order o) {
        var lines = items.findByOrderIdOrderByCreatedAt(o.id).stream().filter(i -> !i.cancelled)
                .map(i -> new BillCalculator.Line(i.unitPrice, i.quantity, i.taxRatePct, i.taxInclusive, i.taxSplit)).toList();
        Outlet outlet = outlets.findById(o.outletId).orElseThrow();
        BigDecimal sc = o.orderType == OrderType.DINE_IN ? outlet.serviceChargePct : BigDecimal.ZERO;
        var t = BillCalculator.compute(lines, o.discountType, o.discountValue, sc, outlet.roundOff);
        o.subtotal = t.subtotal();
        o.discountAmount = t.discount();
        o.serviceCharge = t.serviceCharge();
        o.taxTotal = t.taxTotal();
        o.roundOff = t.roundOff();
        o.total = t.total();
        orders.save(o);
        return t;
    }

    public Order openOrder(Ctx ctx, UUID id) {
        Order o = orders.findByIdAndOutletId(id, ctx.outlet()).orElseThrow(() -> ApiException.notFound("Order"));
        if (!o.status.open()) throw ApiException.conflict("Order #" + o.orderNo + " is already " + o.status.name().toLowerCase());
        return o;
    }

    public void publish(Order o, boolean kitchenToo) {
        live.send(o.outletId, "orders", o.id);
        if (o.tableId != null) live.send(o.outletId, "tables", o.id);
        if (kitchenToo) live.send(o.outletId, "kitchen", o.id);
    }

    // ---------- internals ----------

    private void addLines(Ctx ctx, Order o, List<LineReq> lines) {
        var defaultTax = taxes.findFirstByTenantIdAndIsDefaultTrue(ctx.tenantId()).orElse(null);
        for (var l : lines) {
            MenuItem m = menuItems.findByIdAndTenantId(l.menuItemId(), ctx.tenantId()).filter(x -> x.active)
                    .orElseThrow(() -> ApiException.bad("A dish in this order no longer exists. Refresh the menu."));
            if (!m.available) throw ApiException.conflict(m.name + " is sold out");
            if (m.stockLeft != null && l.quantity() > m.stockLeft) throw ApiException.conflict("Only " + m.stockLeft + " " + m.name + " left");
            var vs = variants.findByItemIdOrderBySortOrder(m.id);
            MenuVariant v = null;
            if (!vs.isEmpty()) {
                if (l.variantId() == null) throw ApiException.bad("Choose a size for " + m.name);
                v = vs.stream().filter(x -> x.id.equals(l.variantId())).findFirst().orElseThrow(() -> ApiException.bad("That size of " + m.name + " is no longer offered"));
            } else if (l.variantId() != null) throw ApiException.bad(m.name + " has no sizes");
            var allowed = addOns.findByItemIdOrderBySortOrder(m.id).stream().collect(Collectors.toMap(a -> a.id, Function.identity()));
            List<AddOn> chosen = new ArrayList<>();
            for (UUID aid : Optional.ofNullable(l.addOnIds()).orElse(List.of())) {
                var a = allowed.get(aid);
                if (a == null) throw ApiException.bad("An add-on for " + m.name + " is no longer offered");
                chosen.add(a);
            }
            var tax = m.taxConfigId != null ? taxes.findById(m.taxConfigId).orElse(defaultTax) : defaultTax;
            var it = new OrderItem();
            it.orderId = o.id;
            it.menuItemId = m.id;
            it.variantId = v == null ? null : v.id;
            it.itemName = m.name;
            it.variantName = v == null ? null : v.name;
            it.addonsLabel = chosen.isEmpty() ? null : chosen.stream().map(a -> a.name).collect(Collectors.joining(", "));
            it.unitPrice = (v == null ? m.price : v.price).add(chosen.stream().map(a -> a.price).reduce(BigDecimal.ZERO, BigDecimal::add));
            it.quantity = l.quantity();
            it.taxRatePct = tax == null ? BigDecimal.ZERO : tax.ratePct;
            it.taxInclusive = tax != null && tax.inclusive;
            it.taxSplit = tax == null || tax.splitCgstSgst;
            it.station = m.station;
            it.notes = trim(l.notes());
            items.save(it);
        }
        items.flush();
    }

    private void sendKot(Ctx ctx, Order o, boolean priority, Outlet lockedOutlet) {
        var pending = items.findByOrderIdOrderByCreatedAt(o.id).stream().filter(i -> !i.cancelled && !i.sentToKitchen).toList();
        if (pending.isEmpty()) throw ApiException.bad("Nothing new to send to the kitchen");
        var byStation = pending.stream().collect(Collectors.groupingBy(i -> i.station, () -> new EnumMap<>(Station.class), Collectors.toList()));
        byStation.forEach((station, list) -> {
            var t = new KitchenTicket();
            t.tenantId = o.tenantId;
            t.outletId = o.outletId;
            t.orderId = o.id;
            t.kotNo = lockedOutlet.nextKotNo++;
            t.station = station;
            t.priority = priority;
            t.targetMinutes = menuItems.findAllById(list.stream().map(i -> i.menuItemId).toList()).stream().mapToInt(m -> m.prepMinutes).max().orElse(15);
            tickets.save(t);
            for (var i : list) {
                var ti = new KitchenTicketItem();
                ti.ticketId = t.id;
                ti.orderItemId = i.id;
                ti.name = i.displayName();
                ti.quantity = i.quantity;
                ti.notes = i.notes;
                ticketItems.save(ti);
                i.sentToKitchen = true;
                takePortions(i);
            }
        });
        tickets.flush();
        syncStatus(o, ctx.userId(), "KOT sent");
    }

    /** Portions board: count down, sell out at zero. ponytail: cancelled items don't give portions back; staff re-count from the Menu page. */
    private void takePortions(OrderItem i) {
        menuItems.findById(i.menuItemId).filter(m -> m.stockLeft != null).ifPresent(m -> {
            m.stockLeft = Math.max(0, m.stockLeft - i.quantity);
            if (m.stockLeft == 0) m.available = false;
        });
    }

    private void record(Order o, OrderStatus from, OrderStatus to, UUID userId, String note) {
        var h = new OrderStatusHistory();
        h.orderId = o.id;
        h.fromStatus = from;
        h.toStatus = to;
        h.changedBy = userId;
        h.note = note;
        history.save(h);
    }

    static String trim(String s) { return s == null || s.isBlank() ? null : s.trim(); }

    // ---------- queries ----------

    @Transactional(readOnly = true)
    public OrderView detail(Ctx ctx, UUID id) {
        Order o = orders.findByIdAndOutletId(id, ctx.outlet()).orElseThrow(() -> ApiException.notFound("Order"));
        return views(List.of(o), true).getFirst();
    }

    @Transactional(readOnly = true)
    public List<OrderView> open(Ctx ctx) {
        ctx.require(ORDER_TAKE);
        return views(orders.findByStatuses(ctx.outlet(), EnumSet.of(OrderStatus.CREATED, OrderStatus.CONFIRMED, OrderStatus.PREPARING, OrderStatus.READY)), false);
    }

    @Transactional(readOnly = true)
    public List<OrderView> history(Ctx ctx, LocalDate day, String q) {
        ctx.require(ORDER_VIEW_ALL);
        Instant from = day.atStartOfDay(zone).toInstant(), to = day.plusDays(1).atStartOfDay(zone).toInstant();
        return views(orders.history(ctx.outlet(), from, to, q == null ? "" : q.trim(), PageRequest.of(0, 300)), false);
    }

    @Transactional(readOnly = true)
    public List<TableView> floor(Ctx ctx) {
        ctx.require(ORDER_TAKE);
        UUID outletId = ctx.outlet();
        var open = orders.findByStatuses(outletId, EnumSet.of(OrderStatus.CREATED, OrderStatus.CONFIRMED, OrderStatus.PREPARING, OrderStatus.READY));
        Map<UUID, Order> byTable = open.stream().filter(o -> o.tableId != null).collect(Collectors.toMap(o -> o.tableId, Function.identity(), (a, b) -> a));
        var ticketsByOrder = open.isEmpty() ? Map.<UUID, List<KitchenTicket>>of()
                : tickets.findByOrderIdIn(open.stream().map(o -> o.id).toList()).stream().collect(Collectors.groupingBy(t -> t.orderId));
        var allTables = tables.findByOutletIdAndActiveTrueOrderBySortOrderAscLabelAsc(outletId);
        var waiterNames = users.findAllById(allTables.stream().map(t -> t.waiterId).filter(Objects::nonNull).collect(Collectors.toSet())).stream().collect(Collectors.toMap(u -> u.id, u -> u.name));
        var unsentOrders = open.isEmpty() ? Set.<UUID>of() : items.findByOrderIdIn(open.stream().map(o -> o.id).toList()).stream()
                .filter(i -> !i.cancelled && !i.sentToKitchen).map(i -> i.orderId).collect(Collectors.toSet());
        return allTables.stream().map(t -> {
            Order o = byTable.get(t.id);
            if (o == null) return new TableView(t.id, t.label, t.seats, t.areaId, "FREE", null, null, null, null, null, null, 0, null, null, t.waiterId, waiterNames.get(t.waiterId), null);
            var ts = ticketsByOrder.getOrDefault(o.id, List.of());
            int ready = (int) ts.stream().filter(k -> k.status == KitchenTicket.Status.READY).count();
            String state = o.billRequested ? "BILL_REQUESTED" : ready > 0 ? "READY_TO_SERVE" : "OCCUPIED";
            // Most urgent wait first: bill asked > food ready on the pass > items not yet sent (e.g. guest ordered by QR) > food cooking.
            Instant readySince = ts.stream().filter(k -> k.status == KitchenTicket.Status.READY).map(k -> k.readyAt != null ? k.readyAt : k.createdAt).min(Instant::compareTo).orElse(null);
            Instant cookingSince = ts.stream().filter(k -> EnumSet.of(KitchenTicket.Status.NEW, KitchenTicket.Status.ACCEPTED, KitchenTicket.Status.PREPARING).contains(k.status))
                    .map(k -> k.createdAt).min(Instant::compareTo).orElse(null);
            String waitingFor = null; Instant waitingSince = null;
            if (o.billRequested) { waitingFor = "BILL"; waitingSince = o.billRequestedAt != null ? o.billRequestedAt : o.updatedAt; }
            else if (readySince != null) { waitingFor = "SERVE"; waitingSince = readySince; }
            else if (unsentOrders.contains(o.id)) { waitingFor = "ORDER"; waitingSince = o.updatedAt; }
            else if (cookingSince != null) { waitingFor = "FOOD"; waitingSince = cookingSince; }
            return new TableView(t.id, t.label, t.seats, t.areaId, state, o.id, o.orderNo, o.status, o.total, o.guests, o.createdAt, ready, waitingFor, waitingSince, t.waiterId, waiterNames.get(t.waiterId), o.source);
        }).toList();
    }

    private List<OrderView> views(List<Order> list, boolean full) {
        if (list.isEmpty()) return List.of();
        var ids = list.stream().map(o -> o.id).toList();
        var itemsBy = items.findByOrderIdIn(ids).stream().sorted(Comparator.comparing(i -> i.createdAt)).collect(Collectors.groupingBy(i -> i.orderId));
        var ticketList = tickets.findByOrderIdIn(ids);
        var ticketById = ticketList.stream().collect(Collectors.toMap(t -> t.id, Function.identity()));
        var ticketsBy = ticketList.stream().sorted(Comparator.comparing(t -> t.createdAt)).collect(Collectors.groupingBy(t -> t.orderId));
        Map<UUID, String> kitchenStatusByItem = new HashMap<>();
        if (!ticketList.isEmpty())
            ticketItems.findByTicketIdIn(ticketById.keySet()).forEach(ti -> kitchenStatusByItem.put(ti.orderItemId, ticketById.get(ti.ticketId).status.name()));
        var invoiceBy = invoices.findByOrderIdIn(ids).stream().collect(Collectors.toMap(i -> i.orderId, i -> i.invoiceNo));
        var tableLabels = tables.findAllById(list.stream().map(o -> o.tableId).filter(Objects::nonNull).collect(Collectors.toSet()))
                .stream().collect(Collectors.toMap(t -> t.id, t -> t.label));
        Set<UUID> userIds = list.stream().map(o -> o.createdBy).filter(Objects::nonNull).collect(Collectors.toSet());
        Map<UUID, List<OrderStatusHistory>> histBy = new HashMap<>();
        if (full) list.forEach(o -> {
            var h = history.findByOrderIdOrderByChangedAt(o.id);
            histBy.put(o.id, h);
            h.forEach(x -> { if (x.changedBy != null) userIds.add(x.changedBy); });
        });
        var names = users.findAllById(userIds).stream().collect(Collectors.toMap(u -> u.id, u -> u.name));

        return list.stream().map(o -> new OrderView(o.id, o.orderNo, o.orderType, o.channel, o.platformOrderRef, o.commissionPct, o.source, o.tableId, tableLabels.get(o.tableId), o.status,
                o.customerName, o.customerPhone, o.deliveryAddress, o.guests, o.notes, o.billRequested,
                o.discountType, o.discountValue, o.discountReason, o.subtotal, o.discountAmount, o.serviceCharge, o.taxTotal, o.roundOff,
                o.total, o.paidTotal, o.refundedTotal, o.balance(), o.paymentStatus, invoiceBy.get(o.id), o.createdAt, o.completedAt,
                names.get(o.createdBy),
                itemsBy.getOrDefault(o.id, List.of()).stream().map(i -> new ItemView(i.id, i.menuItemId, i.itemName, i.variantName, i.addonsLabel,
                        i.unitPrice, i.quantity, i.unitPrice.multiply(BigDecimal.valueOf(i.quantity)), i.notes, i.station, i.sentToKitchen, i.cancelled,
                        kitchenStatusByItem.get(i.id))).toList(),
                ticketsBy.getOrDefault(o.id, List.of()).stream().map(t -> new TicketSummary(t.id, t.kotNo, t.station, t.status, t.createdAt)).toList(),
                full ? payments.findByOrderIdOrderByCreatedAt(o.id).stream().map(p -> new PaymentView(p.id, p.method, p.amount, p.tendered, p.changeGiven, p.reference, p.createdAt)).toList() : null,
                full ? refunds.findByOrderIdOrderByCreatedAt(o.id).stream().map(r -> new RefundView(r.id, r.method, r.amount, r.reason, r.createdAt)).toList() : null,
                full ? histBy.get(o.id).stream().map(h -> new HistoryView(h.fromStatus, h.toStatus, names.get(h.changedBy), h.note, h.changedAt)).toList() : null
        )).toList();
    }
    static String label(Channel c) { return c == Channel.SWIGGY ? "Swiggy" : c == Channel.ZOMATO ? "Zomato" : "Direct"; }
}
