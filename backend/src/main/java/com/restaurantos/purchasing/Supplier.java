package com.restaurantos.purchasing;

import jakarta.persistence.*;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Entity
@Table(name = "supplier")
public class Supplier {
    @Id @GeneratedValue(strategy = GenerationType.UUID) public UUID id;
    public UUID tenantId;
    public String name;
    public String contactName;
    public String phone;
    public String email;
    public String gstin;
    public String address;
    public int paymentTermsDays;
    public String notes;
    public boolean active = true;
    public Instant createdAt = Instant.now();
    public Instant updatedAt = Instant.now();

    @PreUpdate void touch() { updatedAt = Instant.now(); }

    public interface Repo extends JpaRepository<Supplier, UUID> {
        List<Supplier> findByTenantIdAndActiveTrueOrderByNameAsc(UUID tenantId);
        Optional<Supplier> findByIdAndTenantId(UUID id, UUID tenantId);
    }
}
