package com.restaurantos.guests;

import jakarta.persistence.*;
import org.springframework.data.jpa.repository.JpaRepository;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/** A regular, known by phone number. Built up automatically from paid bills that carry a phone. */
@Entity
@Table(name = "customer")
public class Customer {
    @Id @GeneratedValue(strategy = GenerationType.UUID) public UUID id;
    public UUID tenantId;
    public String phone;
    public String name;
    public LocalDate birthday;
    public int visits;
    public BigDecimal totalSpent = BigDecimal.ZERO;
    public int points;
    public Instant firstVisit = Instant.now();
    public Instant lastVisit = Instant.now();

    public interface Repo extends JpaRepository<Customer, UUID> {
        Optional<Customer> findByTenantIdAndPhone(UUID tenantId, String phone);
        Optional<Customer> findByIdAndTenantId(UUID id, UUID tenantId);
        List<Customer> findTop500ByTenantIdOrderByLastVisitDesc(UUID tenantId);
    }
}
