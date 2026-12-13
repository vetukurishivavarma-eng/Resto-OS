package com.restaurantos.setup;

import jakarta.persistence.*;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Entity
@Table(name = "dining_table")
public class DiningTable {
    @Id @GeneratedValue(strategy = GenerationType.UUID) public UUID id;
    public UUID tenantId;
    public UUID outletId;
    public UUID areaId;
    public String label;
    public int seats = 4;
    public boolean active = true;
    public int sortOrder;
    public Instant createdAt = Instant.now();
    public Instant updatedAt = Instant.now();

    @PreUpdate void touch() { updatedAt = Instant.now(); }

    public interface Repo extends JpaRepository<DiningTable, UUID> {
        List<DiningTable> findByOutletIdAndActiveTrueOrderBySortOrderAscLabelAsc(UUID outletId);
        Optional<DiningTable> findByIdAndOutletId(UUID id, UUID outletId);
    }
}
