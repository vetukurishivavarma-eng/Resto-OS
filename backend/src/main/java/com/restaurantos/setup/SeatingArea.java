package com.restaurantos.setup;

import jakarta.persistence.*;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Entity
@Table(name = "seating_area")
public class SeatingArea {
    @Id @GeneratedValue(strategy = GenerationType.UUID) public UUID id;
    public UUID tenantId;
    public UUID outletId;
    public String name;
    public int sortOrder;
    public Instant createdAt = Instant.now();
    public Instant updatedAt = Instant.now();

    public interface Repo extends JpaRepository<SeatingArea, UUID> {
        List<SeatingArea> findByOutletIdOrderBySortOrderAscNameAsc(UUID outletId);
        Optional<SeatingArea> findByIdAndOutletId(UUID id, UUID outletId);
    }
}
