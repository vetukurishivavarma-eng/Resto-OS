package com.restaurantos.orders;

import jakarta.persistence.*;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

@Entity
@Table(name = "order_status_history")
public class OrderStatusHistory {
    @Id @GeneratedValue(strategy = GenerationType.UUID) public UUID id;
    public UUID orderId;
    @Enumerated(EnumType.STRING) public OrderStatus fromStatus;
    @Enumerated(EnumType.STRING) public OrderStatus toStatus;
    public UUID changedBy;
    public String note;
    public Instant changedAt = Instant.now();

    public interface Repo extends JpaRepository<OrderStatusHistory, UUID> {
        List<OrderStatusHistory> findByOrderIdOrderByChangedAt(UUID orderId);
    }
}
