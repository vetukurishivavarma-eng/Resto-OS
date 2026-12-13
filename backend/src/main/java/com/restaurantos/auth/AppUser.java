package com.restaurantos.auth;

import jakarta.persistence.*;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.*;
import java.util.stream.Collectors;

@Entity
@Table(name = "app_user")
public class AppUser {
    @Id @GeneratedValue(strategy = GenerationType.UUID) public UUID id;
    public UUID tenantId;
    public String name;
    public String username;
    public String phone;
    public String passwordHash;
    @Enumerated(EnumType.STRING) public Role role;
    public String extraPermissions = "";
    public String kitchenStation;
    public boolean active = true;
    public Instant lastLoginAt;
    public Instant createdAt = Instant.now();
    public Instant updatedAt = Instant.now();

    @PreUpdate void touch() { updatedAt = Instant.now(); }

    public Set<Perm> extras() {
        if (extraPermissions == null || extraPermissions.isBlank()) return EnumSet.noneOf(Perm.class);
        return Arrays.stream(extraPermissions.split(",")).map(String::trim).filter(s -> !s.isEmpty())
                .map(Perm::valueOf).collect(Collectors.toCollection(() -> EnumSet.noneOf(Perm.class)));
    }

    public void setExtras(Collection<Perm> perms) {
        extraPermissions = perms == null ? "" : perms.stream().map(Enum::name).sorted().collect(Collectors.joining(","));
    }

    public Set<Perm> permissions() {
        EnumSet<Perm> all = EnumSet.noneOf(Perm.class);
        all.addAll(role.defaults);
        all.addAll(extras());
        return all;
    }

    public interface Repo extends JpaRepository<AppUser, UUID> {
        Optional<AppUser> findByUsernameIgnoreCase(String username);
        boolean existsByUsernameIgnoreCase(String username);
        List<AppUser> findByTenantIdOrderByName(UUID tenantId);
        Optional<AppUser> findByIdAndTenantId(UUID id, UUID tenantId);

        @Query(value = "select outlet_id from user_outlet where user_id = :userId", nativeQuery = true)
        List<UUID> outletIds(UUID userId);

        @Modifying @Query(value = "delete from user_outlet where user_id = :userId", nativeQuery = true)
        void clearOutlets(UUID userId);

        @Modifying @Query(value = "insert into user_outlet(user_id, outlet_id) values (:userId, :outletId)", nativeQuery = true)
        void addOutlet(UUID userId, UUID outletId);
    }
}
