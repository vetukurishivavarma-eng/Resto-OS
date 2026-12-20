package com.restaurantos.kitchen;

import jakarta.persistence.*;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Entity
@Table(name = "kitchen_ticket")
public class KitchenTicket {
    public enum Status { NEW, ACCEPTED, PREPARING, READY, SERVED, CANCELLED }

    @Id @GeneratedValue(strategy = GenerationType.UUID) public UUID id;
    public UUID tenantId;
    public UUID outletId;
    public UUID orderId;
    public long kotNo;
    @Enumerated(EnumType.STRING) public Station station;
    @Enumerated(EnumType.STRING) public Status status = Status.NEW;
    public boolean priority;
    /** Minutes until this KOT counts as late: its slowest dish's prep time. */
    public int targetMinutes = 15;
    public Instant createdAt = Instant.now();
    public Instant acceptedAt;
    public Instant startedAt;
    public Instant readyAt;
    public Instant updatedAt = Instant.now();

    @PreUpdate void touch() { updatedAt = Instant.now(); }

    public interface Repo extends JpaRepository<KitchenTicket, UUID> {
        List<KitchenTicket> findByOrderIdOrderByCreatedAt(UUID orderId);
        List<KitchenTicket> findByOrderIdIn(Collection<UUID> orderIds);
        Optional<KitchenTicket> findByIdAndOutletId(UUID id, UUID outletId);

        /** Live board: everything not yet served, plus recently served so a mis-tap can be undone. */
        @Query("""
               select t from KitchenTicket t where t.outletId = :outletId
               and (t.status in (com.restaurantos.kitchen.KitchenTicket.Status.NEW, com.restaurantos.kitchen.KitchenTicket.Status.ACCEPTED,
                                 com.restaurantos.kitchen.KitchenTicket.Status.PREPARING, com.restaurantos.kitchen.KitchenTicket.Status.READY)
                    or (t.status = com.restaurantos.kitchen.KitchenTicket.Status.SERVED and t.updatedAt > :servedSince))
               order by t.priority desc, t.createdAt""")
        List<KitchenTicket> board(UUID outletId, Instant servedSince);
    }
}
