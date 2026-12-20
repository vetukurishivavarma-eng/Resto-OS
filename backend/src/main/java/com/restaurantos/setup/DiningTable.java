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
    /** Waiter whose section this table is in (calls go to them first). */
    public UUID waiterId;
    /** Secret in the table's QR link; whoever has it can see the menu and call a waiter to this table. */
    public String publicToken = java.util.HexFormat.of().formatHex(randomBytes());
    public Instant createdAt = Instant.now();
    public Instant updatedAt = Instant.now();

    private static byte[] randomBytes() { var b = new byte[16]; new java.security.SecureRandom().nextBytes(b); return b; }

    @PreUpdate void touch() { updatedAt = Instant.now(); }

    public interface Repo extends JpaRepository<DiningTable, UUID> {
        List<DiningTable> findByOutletIdAndActiveTrueOrderBySortOrderAscLabelAsc(UUID outletId);
        Optional<DiningTable> findByIdAndOutletId(UUID id, UUID outletId);
        Optional<DiningTable> findByPublicToken(String publicToken);
    }
}
