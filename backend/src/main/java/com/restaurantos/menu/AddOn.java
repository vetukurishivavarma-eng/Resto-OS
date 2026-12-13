package com.restaurantos.menu;

import jakarta.persistence.*;
import org.springframework.data.jpa.repository.JpaRepository;

import java.math.BigDecimal;
import java.util.Collection;
import java.util.List;
import java.util.UUID;

@Entity
@Table(name = "add_on")
public class AddOn {
    @Id @GeneratedValue(strategy = GenerationType.UUID) public UUID id;
    public UUID itemId;
    public String name;
    public BigDecimal price;
    public int sortOrder;

    public interface Repo extends JpaRepository<AddOn, UUID> {
        List<AddOn> findByItemIdInOrderBySortOrder(Collection<UUID> itemIds);
        List<AddOn> findByItemIdOrderBySortOrder(UUID itemId);
    }
}
