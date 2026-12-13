package com.restaurantos.kitchen;

import jakarta.persistence.*;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;
import java.util.UUID;

@Entity
@Table(name = "kitchen_ticket_item")
public class KitchenTicketItem {
    @Id @GeneratedValue(strategy = GenerationType.UUID) public UUID id;
    public UUID ticketId;
    public UUID orderItemId;
    public String name;
    public int quantity;
    public String notes;
    public boolean cancelled;

    public interface Repo extends JpaRepository<KitchenTicketItem, UUID> {
        List<KitchenTicketItem> findByTicketIdIn(Collection<UUID> ticketIds);
        List<KitchenTicketItem> findByOrderItemId(UUID orderItemId);
        List<KitchenTicketItem> findByTicketId(UUID ticketId);
    }
}
