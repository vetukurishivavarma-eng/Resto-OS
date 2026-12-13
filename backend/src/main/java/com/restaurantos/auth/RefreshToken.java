package com.restaurantos.auth;

import jakarta.persistence.*;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

@Entity
@Table(name = "refresh_token")
public class RefreshToken {
    @Id @GeneratedValue(strategy = GenerationType.UUID) public UUID id;
    public UUID userId;
    public String tokenHash;   // SHA-256 of the token; the raw token is never stored
    public Instant expiresAt;
    public boolean revoked;
    public Instant createdAt = Instant.now();

    public interface Repo extends JpaRepository<RefreshToken, UUID> {
        Optional<RefreshToken> findByTokenHash(String hash);

        @Modifying @Query("update RefreshToken t set t.revoked = true where t.userId = :userId")
        void revokeAll(UUID userId);
    }
}
