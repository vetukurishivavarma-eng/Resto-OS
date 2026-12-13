package com.restaurantos.audit;

import com.restaurantos.auth.Ctx;
import jakarta.persistence.*;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

@Entity
@Table(name = "audit_log")
public class AuditLog {
    @Id @GeneratedValue(strategy = GenerationType.UUID) public UUID id;
    public UUID tenantId;
    public UUID outletId;
    public UUID userId;
    public String userName;
    public String action;
    public String entity;
    public UUID entityId;
    public String details;
    public Instant createdAt = Instant.now();

    public interface Repo extends JpaRepository<AuditLog, UUID> {
        List<AuditLog> findByTenantIdOrderByCreatedAtDesc(UUID tenantId, Pageable page);
    }

    /** Records sensitive operations (discounts, cancellations, refunds, bill edits, staff changes). */
    @Service
    public static class Audit {
        private final Repo repo;

        public Audit(Repo repo) { this.repo = repo; }

        public void log(Ctx ctx, String action, String entity, UUID entityId, String details) {
            var a = new AuditLog();
            a.tenantId = ctx.tenantId();
            a.outletId = ctx.outletId();
            a.userId = ctx.userId();
            a.userName = ctx.name();
            a.action = action;
            a.entity = entity;
            a.entityId = entityId;
            a.details = details == null ? null : details.length() > 1000 ? details.substring(0, 1000) : details;
            repo.save(a);
        }
    }
}
