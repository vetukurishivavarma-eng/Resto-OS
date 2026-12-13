package com.restaurantos.inventory;

import jakarta.persistence.*;
import org.springframework.data.jpa.repository.JpaRepository;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/** A raw material. Shared by all outlets of a restaurant; stock is per outlet (see stock table). */
@Entity
@Table(name = "ingredient")
public class Ingredient {
    public enum Unit { KG, G, L, ML, PC }

    @Id @GeneratedValue(strategy = GenerationType.UUID) public UUID id;
    public UUID tenantId;
    public String name;
    @Enumerated(EnumType.STRING) public Unit unit;
    public String category;
    public BigDecimal costPerUnit = BigDecimal.ZERO;
    public boolean active = true;
    public Instant createdAt = Instant.now();
    public Instant updatedAt = Instant.now();

    @PreUpdate void touch() { updatedAt = Instant.now(); }

    public interface Repo extends JpaRepository<Ingredient, UUID> {
        List<Ingredient> findByTenantIdAndActiveTrueOrderByNameAsc(UUID tenantId);
        Optional<Ingredient> findByIdAndTenantId(UUID id, UUID tenantId);
    }
}
