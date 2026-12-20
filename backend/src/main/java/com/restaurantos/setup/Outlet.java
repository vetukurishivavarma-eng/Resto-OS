package com.restaurantos.setup;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.*;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Entity
@Table(name = "outlet")
public class Outlet {
    @Id @GeneratedValue(strategy = GenerationType.UUID) public UUID id;
    public UUID tenantId;
    public UUID restaurantId;
    public String name;
    public String address;
    public String city;
    public String stateCode;
    public String phone;
    public String gstin;
    public LocalTime opensAt;
    public LocalTime closesAt;
    public BigDecimal serviceChargePct = BigDecimal.ZERO;
    public BigDecimal swiggyCommissionPct = BigDecimal.ZERO;
    public BigDecimal zomatoCommissionPct = BigDecimal.ZERO;
    /** Floor-map service targets, minutes: waiter call answered, order taken, food out, food served, bill brought. */
    public int waitCallMin = 2, waitOrderMin = 2, waitFoodMin = 20, waitServeMin = 2, waitBillMin = 5;
    public boolean roundOff = true;
    public String invoicePrefix = "INV";
    @JsonIgnore public long nextInvoiceNo = 1;
    @JsonIgnore public long nextOrderNo = 1;
    @JsonIgnore public long nextPoNo = 1;
    @JsonIgnore public long nextGrnNo = 1;
    @JsonIgnore public long nextKotNo = 1;
    public String receiptHeader;
    public String receiptFooter = "Thank you! Visit again.";
    public boolean active = true;
    public Instant createdAt = Instant.now();
    public Instant updatedAt = Instant.now();

    @PreUpdate void touch() { updatedAt = Instant.now(); }

    public interface Repo extends JpaRepository<Outlet, UUID> {
        List<Outlet> findByTenantIdOrderByCreatedAt(UUID tenantId);
        Optional<Outlet> findByIdAndTenantId(UUID id, UUID tenantId);
        boolean existsByIdAndTenantId(UUID id, UUID tenantId);

        /** Row lock for handing out order / KOT / invoice numbers without gaps or duplicates. */
        @Lock(LockModeType.PESSIMISTIC_WRITE)
        @Query("select o from Outlet o where o.id = :id")
        Outlet lock(UUID id);
    }
}
