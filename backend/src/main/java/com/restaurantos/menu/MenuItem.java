package com.restaurantos.menu;

import com.restaurantos.kitchen.Station;
import jakarta.persistence.*;
import org.springframework.data.jpa.repository.JpaRepository;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Entity
@Table(name = "menu_item")
public class MenuItem {
    @Id @GeneratedValue(strategy = GenerationType.UUID) public UUID id;
    public UUID tenantId;
    public UUID categoryId;
    public String name;
    public String shortCode;
    public String description;
    public BigDecimal price;
    @Enumerated(EnumType.STRING) public FoodType foodType = FoodType.VEG;
    @Enumerated(EnumType.STRING) public Station station = Station.KITCHEN;
    public UUID taxConfigId;
    public String imagePath;
    public boolean available = true;
    public boolean active = true;
    public int sortOrder;
    public Instant createdAt = Instant.now();
    public Instant updatedAt = Instant.now();

    @PreUpdate void touch() { updatedAt = Instant.now(); }

    public interface Repo extends JpaRepository<MenuItem, UUID> {
        List<MenuItem> findByTenantIdAndActiveTrueOrderBySortOrderAscNameAsc(UUID tenantId);
        Optional<MenuItem> findByIdAndTenantId(UUID id, UUID tenantId);
        long countByCategoryIdAndActiveTrue(UUID categoryId);
    }
}
