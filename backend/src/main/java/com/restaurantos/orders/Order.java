package com.restaurantos.orders;

import jakarta.persistence.*;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Entity
@Table(name = "orders")
public class Order {
    @Id @GeneratedValue(strategy = GenerationType.UUID) public UUID id;
    public UUID tenantId;
    public UUID outletId;
    public long orderNo;
    @Enumerated(EnumType.STRING) public OrderType orderType;
    public UUID tableId;
    @Enumerated(EnumType.STRING) public Channel channel = Channel.DIRECT;
    public String platformOrderRef;
    public BigDecimal commissionPct = BigDecimal.ZERO;
    /** STAFF, TABLE_QR (guest ordered from the table) or ONLINE (restaurant's own ordering page). */
    public String source = "STAFF";
    @Enumerated(EnumType.STRING) public OrderStatus status = OrderStatus.CREATED;
    public String customerName;
    public String customerPhone;
    public String deliveryAddress;
    public Integer guests;
    public String notes;
    public boolean billRequested;
    public Instant billRequestedAt;
    public String discountType;   // PERCENT | FLAT
    public BigDecimal discountValue = BigDecimal.ZERO;
    public String discountReason;
    public BigDecimal subtotal = BigDecimal.ZERO;
    public BigDecimal discountAmount = BigDecimal.ZERO;
    public BigDecimal serviceCharge = BigDecimal.ZERO;
    public BigDecimal taxTotal = BigDecimal.ZERO;
    public BigDecimal roundOff = BigDecimal.ZERO;
    public BigDecimal total = BigDecimal.ZERO;
    public BigDecimal paidTotal = BigDecimal.ZERO;
    public BigDecimal refundedTotal = BigDecimal.ZERO;
    public String paymentStatus = "UNPAID";
    public String clientRequestId;
    public UUID createdBy;
    public Instant createdAt = Instant.now();
    public Instant updatedAt = Instant.now();
    public Instant completedAt;
    @Version public long version;

    @PreUpdate void touch() { updatedAt = Instant.now(); }

    public BigDecimal balance() { return total.subtract(paidTotal); }

    public interface Repo extends JpaRepository<Order, UUID> {
        Optional<Order> findByIdAndOutletId(UUID id, UUID outletId);
        Optional<Order> findByTenantIdAndClientRequestId(UUID tenantId, String clientRequestId);
        boolean existsByOutletIdAndChannelAndPlatformOrderRefIgnoreCase(UUID outletId, Channel channel, String platformOrderRef);

        @Query("select o from Order o where o.outletId = :outletId and o.status in :statuses order by o.createdAt")
        List<Order> findByStatuses(UUID outletId, Collection<OrderStatus> statuses);

        @Query("select o from Order o where o.tableId = :tableId and o.status not in (com.restaurantos.orders.OrderStatus.COMPLETED, com.restaurantos.orders.OrderStatus.CANCELLED)")
        List<Order> openForTable(UUID tableId);

        Optional<Order> findFirstByTableIdAndStatusAndCompletedAtAfterOrderByCompletedAtDesc(UUID tableId, OrderStatus status, Instant after);

        @Query("""
               select o from Order o where o.outletId = :outletId and o.createdAt >= :from and o.createdAt < :to
               and (:q = '' or cast(o.orderNo as string) = :q or lower(o.customerName) like lower(concat('%', :q, '%')) or o.customerPhone like concat('%', :q, '%') or lower(o.platformOrderRef) = lower(:q))
               order by o.createdAt desc""")
        List<Order> history(UUID outletId, Instant from, Instant to, String q, Pageable page);
    }
}
