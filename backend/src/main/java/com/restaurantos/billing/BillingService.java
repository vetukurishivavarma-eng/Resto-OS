package com.restaurantos.billing;

import com.restaurantos.audit.AuditLog;
import com.restaurantos.auth.Ctx;
import com.restaurantos.common.ApiException;
import com.restaurantos.orders.Order;
import com.restaurantos.orders.OrderItem;
import com.restaurantos.orders.OrderService;
import com.restaurantos.orders.OrderStatus;
import com.restaurantos.setup.Outlet;
import com.restaurantos.setup.Restaurant;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static com.restaurantos.auth.Perm.*;

@Service
public class BillingService {
    private final Order.Repo orders;
    private final OrderItem.Repo items;
    private final Invoice.Repo invoices;
    private final Payment.Repo payments;
    private final Refund.Repo refunds;
    private final Outlet.Repo outlets;
    private final Restaurant.Repo restaurants;
    private final OrderService orderService;
    private final AuditLog.Audit audit;

    private final com.restaurantos.guests.CustomerService customers;

    public BillingService(Order.Repo orders, OrderItem.Repo items, Invoice.Repo invoices, Payment.Repo payments, Refund.Repo refunds,
                          Outlet.Repo outlets, Restaurant.Repo restaurants, OrderService orderService, AuditLog.Audit audit,
                          com.restaurantos.guests.CustomerService customers) {
        this.customers = customers;
        this.orders = orders;
        this.items = items;
        this.invoices = invoices;
        this.payments = payments;
        this.refunds = refunds;
        this.outlets = outlets;
        this.restaurants = restaurants;
        this.orderService = orderService;
        this.audit = audit;
    }

    public record PayReq(@NotNull Payment.Method method, @NotNull @Positive @Digits(integer = 10, fraction = 2) BigDecimal amount,
                         @PositiveOrZero @Digits(integer = 10, fraction = 2) BigDecimal tendered, @Size(max = 80) String reference) {}

    public record SettleReq(@NotEmpty @Size(max = 10) List<@Valid PayReq> payments, @Size(max = 60) String clientRequestId) {}

    public record RefundReq(@NotNull Payment.Method method, @NotNull @Positive @Digits(integer = 10, fraction = 2) BigDecimal amount,
                            @NotBlank @Size(max = 200) String reason) {}

    public record InvoiceView(String invoiceNo, Instant issuedAt, BigDecimal cgst, BigDecimal sgst, BigDecimal otherTax, String gstin, int printCount) {}

    public record ReceiptView(String restaurantName, String legalName, String fssaiNo, String currency, String outletName, String address,
                              String phone, String header, String footer, InvoiceView invoice, OrderService.OrderView order) {}

    /** Issue (or refresh) the invoice for an open order: the "Print bill" step. */
    @Transactional
    public ReceiptView bill(Ctx ctx, UUID orderId) {
        ctx.require(BILL_SETTLE);
        Order o = orderService.openOrder(ctx, orderId);
        ensureInvoice(o);
        orderService.publish(o, false);
        return receipt(ctx, orderId);
    }

    /**
     * Record one or more payments (cash / card / UPI, any mix). Idempotent on clientRequestId: a retried
     * request returns the current receipt without recording anything twice. Full payment completes the order.
     */
    @Transactional
    public ReceiptView settle(Ctx ctx, UUID orderId, SettleReq r) {
        ctx.require(BILL_SETTLE);
        String key = r.clientRequestId() == null || r.clientRequestId().isBlank() ? null : r.clientRequestId().trim();
        if (key != null && payments.existsByTenantIdAndClientRequestId(ctx.tenantId(), key + ":0")) return receipt(ctx, orderId);
        Order o = orderService.openOrder(ctx, orderId);
        ensureInvoice(o);
        BigDecimal sum = r.payments().stream().map(PayReq::amount).reduce(BigDecimal.ZERO, BigDecimal::add);
        if (sum.compareTo(o.balance()) > 0) throw ApiException.bad("Payments (" + sum + ") are more than the amount due (" + o.balance() + ")");
        for (int i = 0; i < r.payments().size(); i++) {
            PayReq pr = r.payments().get(i);
            if (pr.method() == Payment.Method.PLATFORM && o.channel == com.restaurantos.orders.Channel.DIRECT)
                throw ApiException.bad("'Paid on app' is only for Swiggy and Zomato orders");
            var p = new Payment();
            p.tenantId = o.tenantId;
            p.outletId = o.outletId;
            p.orderId = o.id;
            p.method = pr.method();
            p.amount = pr.amount();
            if (pr.method() == Payment.Method.CASH && pr.tendered() != null) {
                if (pr.tendered().compareTo(pr.amount()) < 0) throw ApiException.bad("Cash received is less than the amount");
                p.tendered = pr.tendered();
                p.changeGiven = pr.tendered().subtract(pr.amount());
            }
            p.reference = pr.reference() == null || pr.reference().isBlank() ? null : pr.reference().trim();
            p.clientRequestId = key == null ? null : key + ":" + i;
            p.recordedBy = ctx.userId();
            payments.save(p);
        }
        o.paidTotal = o.paidTotal.add(sum);
        if (o.balance().signum() <= 0) {
            o.paymentStatus = "PAID";
            o.billRequested = false;
            orderService.transition(o, OrderStatus.COMPLETED, ctx.userId(), "Settled");
            customers.recordVisit(o);
        } else {
            o.paymentStatus = "PARTIAL";
            orders.save(o);
        }
        orderService.publish(o, false);
        return receipt(ctx, orderId);
    }

    @Transactional
    public ReceiptView refund(Ctx ctx, UUID orderId, RefundReq r) {
        ctx.require(REFUND);
        Order o = orders.findByIdAndOutletId(orderId, ctx.outlet()).orElseThrow(() -> ApiException.notFound("Order"));
        BigDecimal refundable = o.paidTotal.subtract(o.refundedTotal);
        if (r.amount().compareTo(refundable) > 0) throw ApiException.bad("Only " + refundable + " can be refunded on this order");
        var f = new Refund();
        f.tenantId = o.tenantId;
        f.outletId = o.outletId;
        f.orderId = o.id;
        f.method = r.method();
        f.amount = r.amount();
        f.reason = r.reason().trim();
        f.refundedBy = ctx.userId();
        refunds.save(f);
        o.refundedTotal = o.refundedTotal.add(r.amount());
        if (o.refundedTotal.compareTo(o.paidTotal) >= 0) o.paymentStatus = "REFUNDED";
        orders.save(o);
        audit.log(ctx, "REFUND", "Order", o.id, "#" + o.orderNo + ": " + r.amount() + " by " + r.method() + " — " + f.reason);
        orderService.publish(o, false);
        return receipt(ctx, orderId);
    }

    @Transactional(readOnly = true)
    public ReceiptView receipt(Ctx ctx, UUID orderId) {
        if (!ctx.can(BILL_SETTLE) && !ctx.can(ORDER_VIEW_ALL)) ctx.require(BILL_SETTLE);
        var view = orderService.detail(ctx, orderId);
        Outlet out = outlets.findById(ctx.outlet()).orElseThrow();
        Restaurant rest = restaurants.findByTenantId(ctx.tenantId()).orElseThrow();
        var inv = invoices.findByOrderId(orderId).map(i -> new InvoiceView(i.invoiceNo, i.issuedAt, i.cgst, i.sgst, i.otherTax, i.gstin, i.printCount)).orElse(null);
        return new ReceiptView(rest.name, rest.legalName, rest.fssaiNo, rest.currency, out.name,
                String.join(", ", java.util.stream.Stream.of(out.address, out.city).filter(s -> s != null && !s.isBlank()).toList()),
                out.phone, out.receiptHeader, out.receiptFooter, inv, view);
    }

    @Transactional
    public void printed(Ctx ctx, UUID orderId) {
        if (!ctx.can(BILL_SETTLE) && !ctx.can(ORDER_VIEW_ALL)) ctx.require(BILL_SETTLE);
        Order o = orders.findByIdAndOutletId(orderId, ctx.outlet()).orElseThrow(() -> ApiException.notFound("Order"));
        invoices.findByOrderId(o.id).ifPresent(i -> {
            i.printCount++;
            if (i.printCount > 1) audit.log(ctx, "RECEIPT_REPRINT", "Order", o.id, "#" + o.orderNo + " " + i.invoiceNo + " print " + i.printCount);
        });
    }

    private void ensureInvoice(Order o) {
        if (items.findByOrderIdOrderByCreatedAt(o.id).stream().allMatch(i -> i.cancelled)) throw ApiException.bad("Add items before billing");
        var t = orderService.recalc(o);
        var inv = invoices.findByOrderId(o.id).orElse(null);
        if (inv == null) {
            Outlet out = outlets.lock(o.outletId);
            inv = new Invoice();
            inv.tenantId = o.tenantId;
            inv.outletId = o.outletId;
            inv.orderId = o.id;
            inv.invoiceNo = out.invoicePrefix + "-" + String.format("%06d", out.nextInvoiceNo++);
            inv.gstin = out.gstin != null ? out.gstin : restaurants.findByTenantId(o.tenantId).map(x -> x.gstin).orElse(null);
        }
        inv.subtotal = t.subtotal();
        inv.discountAmount = t.discount();
        inv.serviceCharge = t.serviceCharge();
        inv.cgst = t.cgst();
        inv.sgst = t.sgst();
        inv.otherTax = t.otherTax();
        inv.taxTotal = t.taxTotal();
        inv.roundOff = t.roundOff();
        inv.total = t.total();
        invoices.save(inv);
    }
}
