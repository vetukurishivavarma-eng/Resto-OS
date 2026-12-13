package com.restaurantos.menu;

import jakarta.persistence.*;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Entity
@Table(name = "menu_category")
public class MenuCategory {
    @Id @GeneratedValue(strategy = GenerationType.UUID) public UUID id;
    public UUID tenantId;
    public String name;
    public int sortOrder;
    public boolean active = true;
    public Instant createdAt = Instant.now();
    public Instant updatedAt = Instant.now();

    @PreUpdate void touch() { updatedAt = Instant.now(); }

    public interface Repo extends JpaRepository<MenuCategory, UUID> {
        List<MenuCategory> findByTenantIdAndActiveTrueOrderBySortOrderAscNameAsc(UUID tenantId);
        Optional<MenuCategory> findByIdAndTenantId(UUID id, UUID tenantId);
    }
}
