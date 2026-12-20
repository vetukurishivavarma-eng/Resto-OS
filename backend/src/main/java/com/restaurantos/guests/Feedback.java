package com.restaurantos.guests;

import jakarta.persistence.*;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/** A guest's rating of one paid bill, left from the table page. */
@Entity
@Table(name = "feedback")
public class Feedback {
    @Id @GeneratedValue(strategy = GenerationType.UUID) public UUID id;
    public UUID tenantId;
    public UUID outletId;
    public UUID orderId;
    public int rating;
    public String comment;
    public Instant createdAt = Instant.now();

    public interface Repo extends JpaRepository<Feedback, UUID> {
        boolean existsByOrderId(UUID orderId);
        List<Feedback> findByOutletIdAndCreatedAtGreaterThanEqualOrderByCreatedAtDesc(UUID outletId, Instant from);
    }
}
