package com.restaurantos.setup;

import jakarta.persistence.*;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "tenant")
public class Tenant {
    @Id @GeneratedValue(strategy = GenerationType.UUID) public UUID id;
    public String name;
    /** End of the free trial for self-service sign-ups; null = no trial (paying or demo). */
    public Instant trialEndsAt;
    public Instant createdAt = Instant.now();
    public Instant updatedAt = Instant.now();

    public interface Repo extends JpaRepository<Tenant, UUID> {}
}
