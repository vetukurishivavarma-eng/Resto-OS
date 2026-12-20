package com.restaurantos.bookings;

import jakarta.persistence.*;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/** A table booking for a time, or a walk-in on the waitlist (no time). */
@Entity
@Table(name = "reservation")
public class Reservation {
    public enum Kind { BOOKING, WAITLIST }
    public enum Status { WAITING, NOTIFIED, SEATED, CANCELLED, NO_SHOW }

    @Id @GeneratedValue(strategy = GenerationType.UUID) public UUID id;
    public UUID tenantId;
    public UUID outletId;
    @Enumerated(EnumType.STRING) public Kind kind;
    public String name;
    public String phone;
    public int partySize;
    public Instant at;
    public UUID tableId;
    @Enumerated(EnumType.STRING) public Status status = Status.WAITING;
    public String notes;
    public Instant createdAt = Instant.now();
    public Instant updatedAt = Instant.now();

    @PreUpdate void touch() { updatedAt = Instant.now(); }

    public interface Repo extends JpaRepository<Reservation, UUID> {
        Optional<Reservation> findByIdAndOutletId(UUID id, UUID outletId);

        /** Bookings for the day plus every waitlist entry made that day. */
        @Query("""
               select r from Reservation r where r.outletId = :outletId and
               ((r.kind = com.restaurantos.bookings.Reservation.Kind.BOOKING and r.at >= :from and r.at < :to)
                or (r.kind = com.restaurantos.bookings.Reservation.Kind.WAITLIST and r.createdAt >= :from and r.createdAt < :to))
               order by coalesce(r.at, r.createdAt)""")
        List<Reservation> forDay(UUID outletId, Instant from, Instant to);
    }
}
