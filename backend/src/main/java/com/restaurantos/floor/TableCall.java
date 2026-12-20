package com.restaurantos.floor;

import jakarta.persistence.*;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/** A guest asked for a waiter. Open until a waiter taps the table on the floor map. */
@Entity
@Table(name = "table_call")
public class TableCall {
    public enum Reason { ORDER, HELP, BILL }

    @Id @GeneratedValue(strategy = GenerationType.UUID) public UUID id;
    public UUID tenantId;
    public UUID outletId;
    public UUID tableId;
    @Enumerated(EnumType.STRING) public Reason reason;
    public Instant createdAt = Instant.now();
    public Instant arrivedAt;
    public UUID arrivedBy;
    public Integer responseSeconds;

    public interface Repo extends JpaRepository<TableCall, UUID> {
        Optional<TableCall> findByTableIdAndArrivedAtIsNull(UUID tableId);
        Optional<TableCall> findFirstByTableIdOrderByCreatedAtDesc(UUID tableId);
        List<TableCall> findByOutletIdAndCreatedAtGreaterThanEqualOrderByCreatedAtDesc(UUID outletId, Instant from);
    }
}
