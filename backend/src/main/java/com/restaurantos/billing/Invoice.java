package com.restaurantos.billing;

import jakarta.persistence.*;
import org.springframework.data.jpa.repository.JpaRepository;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

@Entity
@Table(name = "invoice")
public class Invoice {
    @Id @GeneratedValue(strategy = GenerationType.UUID) public UUID id;
    public UUID tenantId;
    public UUID outletId;
    public UUID orderId;
    public String invoiceNo;
    public Instant issuedAt = Instant.now();
    public BigDecimal subtotal;
    public BigDecimal discountAmount;
    public BigDecimal serviceCharge;
    public BigDecimal cgst;
    public BigDecimal sgst;
    public BigDecimal otherTax;
    public BigDecimal taxTotal;
    public BigDecimal roundOff;
    public BigDecimal total;
    public String gstin;
    public int printCount;
    public Instant createdAt = Instant.now();

    public interface Repo extends JpaRepository<Invoice, UUID> {
        Optional<Invoice> findByOrderId(UUID orderId);
        java.util.List<Invoice> findByOrderIdIn(java.util.Collection<UUID> orderIds);
    }
}
