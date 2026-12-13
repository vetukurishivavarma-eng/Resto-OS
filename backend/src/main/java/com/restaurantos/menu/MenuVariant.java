package com.restaurantos.menu;

import jakarta.persistence.*;
import org.springframework.data.jpa.repository.JpaRepository;

import java.math.BigDecimal;
import java.util.Collection;
import java.util.List;
import java.util.UUID;

@Entity
@Table(name = "menu_variant")
public class MenuVariant {
    @Id @GeneratedValue(strategy = GenerationType.UUID) public UUID id;
    public UUID itemId;
    public String name;
    public BigDecimal price;
    public int sortOrder;

    public interface Repo extends JpaRepository<MenuVariant, UUID> {
        List<MenuVariant> findByItemIdInOrderBySortOrder(Collection<UUID> itemIds);
        List<MenuVariant> findByItemIdOrderBySortOrder(UUID itemId);
    }
}
