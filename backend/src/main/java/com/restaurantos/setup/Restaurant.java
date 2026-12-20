package com.restaurantos.setup;

import jakarta.persistence.*;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

@Entity
@Table(name = "restaurant")
public class Restaurant {
    @Id @GeneratedValue(strategy = GenerationType.UUID) public UUID id;
    public UUID tenantId;
    public String name;
    public String restaurantType = "CASUAL_DINING";
    public String legalName;
    public String gstin;
    public String fssaiNo;
    public String currency = "INR";
    public String phone;
    public String email;
    /** Where happy guests are sent to leave a review (Google Maps "write a review" link). */
    public String googleReviewUrl;
    public boolean onboardingComplete;
    public Instant createdAt = Instant.now();
    public Instant updatedAt = Instant.now();

    @PreUpdate void touch() { updatedAt = Instant.now(); }

    public interface Repo extends JpaRepository<Restaurant, UUID> {
        Optional<Restaurant> findByTenantId(UUID tenantId);
    }
}
