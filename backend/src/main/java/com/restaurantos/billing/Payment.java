package com.restaurantos.billing;

import jakarta.persistence.*;
import org.springframework.data.jpa.repository.JpaRepository;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

@Entity
@Table(name = "payment")
public class Payment {
    public enum Method { CASH, CARD, UPI, PLATFORM }

    @Id @GeneratedValue(strategy = GenerationType.UUID) public UUID id;
    public UUID tenantId;
    public UUID outletId;
    public UUID orderId;
    @Enumerated(EnumType.STRING) public Method method;
    public BigDecimal amount;
    public BigDecimal tendered;
    public BigDecimal changeGiven;
    public String reference;
    public String status = "RECORDED";
    public String clientRequestId;
    public UUID recordedBy;
    public Instant createdAt = Instant.now();

    public interface Repo extends JpaRepository<Payment, UUID> {
        List<Payment> findByOrderIdOrderByCreatedAt(UUID orderId);
        boolean existsByTenantIdAndClientRequestId(UUID tenantId, String clientRequestId);
    }
}
