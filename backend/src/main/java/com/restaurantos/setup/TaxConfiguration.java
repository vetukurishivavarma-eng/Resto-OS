package com.restaurantos.setup;

import jakarta.persistence.*;
import org.springframework.data.jpa.repository.JpaRepository;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Entity
@Table(name = "tax_configuration")
public class TaxConfiguration {
    @Id @GeneratedValue(strategy = GenerationType.UUID) public UUID id;
    public UUID tenantId;
    public String name;
    public BigDecimal ratePct;
    public boolean inclusive;
    public boolean splitCgstSgst = true;
    public boolean isDefault;
    public boolean active = true;
    public Instant createdAt = Instant.now();
    public Instant updatedAt = Instant.now();

    @PreUpdate void touch() { updatedAt = Instant.now(); }

    public interface Repo extends JpaRepository<TaxConfiguration, UUID> {
        List<TaxConfiguration> findByTenantIdOrderByName(UUID tenantId);
        Optional<TaxConfiguration> findByIdAndTenantId(UUID id, UUID tenantId);
        Optional<TaxConfiguration> findFirstByTenantIdAndIsDefaultTrue(UUID tenantId);
    }
}
