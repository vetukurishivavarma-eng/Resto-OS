package com.restaurantos.setup;

import com.restaurantos.audit.AuditLog;
import com.restaurantos.auth.*;
import com.restaurantos.common.ApiException;
import com.restaurantos.kitchen.Station;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.time.Instant;
import java.util.*;

@RestController
@RequestMapping("/api/staff")
public class StaffController {
    private final AppUser.Repo users;
    private final Outlet.Repo outlets;
    private final RefreshToken.Repo refreshTokens;
    private final PasswordEncoder encoder;
    private final AuditLog.Audit audit;

    public StaffController(AppUser.Repo users, Outlet.Repo outlets, RefreshToken.Repo refreshTokens, PasswordEncoder encoder, AuditLog.Audit audit) {
        this.users = users;
        this.outlets = outlets;
        this.refreshTokens = refreshTokens;
        this.encoder = encoder;
        this.audit = audit;
    }

    public record StaffReq(@NotBlank @Size(max = 120) String name, @NotBlank @Size(min = 3, max = 120) @Pattern(regexp = "^[A-Za-z0-9._@-]+$", message = "Letters, digits, dot, dash or @ only") String username,
                           @Size(max = 20) String phone, @NotNull Role role, @Size(min = 6, max = 100) String password,
                           Set<Perm> extraPermissions, Station kitchenStation, List<UUID> outletIds, Boolean active) {}

    public record PasswordReq(@NotBlank @Size(min = 6, max = 100) String password) {}

    public record StaffView(UUID id, String name, String username, String phone, Role role, Set<Perm> extraPermissions, Set<Perm> permissions,
                            String kitchenStation, boolean active, List<UUID> outletIds, Instant lastLoginAt) {}

    @GetMapping
    public List<StaffView> list() {
        Ctx ctx = Ctx.get();
        ctx.require(Perm.STAFF_MANAGE);
        return users.findByTenantIdOrderByName(ctx.tenantId()).stream().map(this::view).toList();
    }

    @PostMapping @Transactional
    public StaffView create(@Valid @RequestBody StaffReq r) {
        Ctx ctx = Ctx.get();
        ctx.require(Perm.STAFF_MANAGE);
        if (r.role() == Role.OWNER) throw ApiException.bad("Owner accounts are created by signing up");
        if (r.password() == null) throw ApiException.bad("Set a password");
        if (users.existsByUsernameIgnoreCase(r.username().trim())) throw ApiException.conflict("That username is taken");
        var u = new AppUser();
        u.tenantId = ctx.tenantId();
        u.passwordHash = encoder.encode(r.password());
        apply(ctx, u, r);
        audit.log(ctx, "STAFF_CREATED", "User", u.id, u.username + " as " + u.role);
        return view(u);
    }

    @PutMapping("/{id}") @Transactional
    public StaffView update(@PathVariable UUID id, @Valid @RequestBody StaffReq r) {
        Ctx ctx = Ctx.get();
        ctx.require(Perm.STAFF_MANAGE);
        var u = users.findByIdAndTenantId(id, ctx.tenantId()).orElseThrow(() -> ApiException.notFound("Staff member"));
        SetupController.ownerOnlyForOwners(ctx, u.role);
        if (u.role == Role.OWNER && r.role() != Role.OWNER) throw ApiException.bad("An owner's role can't be changed");
        if (u.role != Role.OWNER && r.role() == Role.OWNER) throw ApiException.bad("Owner accounts are created by signing up");
        if (u.id.equals(ctx.userId()) && Boolean.FALSE.equals(r.active())) throw ApiException.bad("You can't deactivate yourself");
        if (!u.username.equalsIgnoreCase(r.username().trim()) && users.existsByUsernameIgnoreCase(r.username().trim())) throw ApiException.conflict("That username is taken");
        apply(ctx, u, r);
        if (!u.active) refreshTokens.revokeAll(u.id);
        audit.log(ctx, "STAFF_UPDATED", "User", u.id, u.username + " role=" + u.role + " extra=" + u.extraPermissions + " active=" + u.active);
        return view(u);
    }

    @PostMapping("/{id}/password") @Transactional
    public void password(@PathVariable UUID id, @Valid @RequestBody PasswordReq r) {
        Ctx ctx = Ctx.get();
        ctx.require(Perm.STAFF_MANAGE);
        var u = users.findByIdAndTenantId(id, ctx.tenantId()).orElseThrow(() -> ApiException.notFound("Staff member"));
        SetupController.ownerOnlyForOwners(ctx, u.role);
        u.passwordHash = encoder.encode(r.password());
        refreshTokens.revokeAll(u.id);
        audit.log(ctx, "PASSWORD_RESET", "User", u.id, u.username);
    }

    private void apply(Ctx ctx, AppUser u, StaffReq r) {
        u.name = r.name().trim();
        u.username = r.username().trim().toLowerCase();
        u.phone = SetupController.blank(r.phone());
        u.role = r.role();
        u.setExtras(r.extraPermissions());
        u.kitchenStation = r.kitchenStation() == null ? null : r.kitchenStation().name();
        if (r.active() != null) u.active = r.active();
        users.save(u);
        if (u.role == Role.OWNER) return;
        List<UUID> wanted = r.outletIds() == null || r.outletIds().isEmpty() ? (ctx.outletId() == null ? List.of() : List.of(ctx.outletId())) : r.outletIds();
        if (wanted.isEmpty()) throw ApiException.bad("Choose at least one outlet");
        for (UUID o : wanted) if (!outlets.existsByIdAndTenantId(o, ctx.tenantId())) throw ApiException.bad("Unknown outlet");
        users.flush();
        users.clearOutlets(u.id);
        new LinkedHashSet<>(wanted).forEach(o -> users.addOutlet(u.id, o));
    }

    private StaffView view(AppUser u) {
        return new StaffView(u.id, u.name, u.username, u.phone, u.role, u.extras(), u.permissions(), u.kitchenStation, u.active,
                u.role == Role.OWNER ? List.of() : users.outletIds(u.id), u.lastLoginAt);
    }
}
