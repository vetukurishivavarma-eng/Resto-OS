package com.restaurantos.billing;

import jakarta.persistence.*;
import org.springframework.data.jpa.repository.JpaRepository;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

@Entity
@Table(name = "refund")
public class Refund {
    @Id @GeneratedValue(strategy = GenerationType.UUID) public UUID id;
    public UUID tenantId;
    public UUID outletId;
    public UUID orderId;
    @Enumerated(EnumType.STRING) public Payment.Method method;
    public BigDecimal amount;
    public String reason;
    public UUID refundedBy;
    public Instant createdAt = Instant.now();

    public interface Repo extends JpaRepository<Refund, UUID> {
        List<Refund> findByOrderIdOrderByCreatedAt(UUID orderId);
    }
}
