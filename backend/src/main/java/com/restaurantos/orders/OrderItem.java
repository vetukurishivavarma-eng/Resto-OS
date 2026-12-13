package com.restaurantos.orders;

import com.restaurantos.kitchen.Station;
import jakarta.persistence.*;
import org.springframework.data.jpa.repository.JpaRepository;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Entity
@Table(name = "order_item")
public class OrderItem {
    @Id @GeneratedValue(strategy = GenerationType.UUID) public UUID id;
    public UUID orderId;
    public UUID menuItemId;
    public UUID variantId;
    public String itemName;
    public String variantName;
    public String addonsLabel;
    public BigDecimal unitPrice;
    public int quantity;
    public BigDecimal taxRatePct = BigDecimal.ZERO;
    public boolean taxInclusive;
    public boolean taxSplit = true;
    @Enumerated(EnumType.STRING) public Station station;
    public String notes;
    public boolean sentToKitchen;
    public boolean cancelled;
    public String cancelReason;
    public Instant createdAt = Instant.now();

    public String displayName() {
        return itemName + (variantName != null ? " (" + variantName + ")" : "") + (addonsLabel != null ? " + " + addonsLabel : "");
    }

    public interface Repo extends JpaRepository<OrderItem, UUID> {
        List<OrderItem> findByOrderIdOrderByCreatedAt(UUID orderId);
        List<OrderItem> findByOrderIdIn(Collection<UUID> orderIds);
        Optional<OrderItem> findByIdAndOrderId(UUID id, UUID orderId);
    }
}
