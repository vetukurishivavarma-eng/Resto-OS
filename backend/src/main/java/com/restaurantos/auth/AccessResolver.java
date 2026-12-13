package com.restaurantos.auth;

import com.restaurantos.setup.Outlet;
import org.springframework.stereotype.Component;

import java.util.HashSet;
import java.util.UUID;

/** Turns a verified user id + requested outlet into a {@link Ctx}. Shared by HTTP and WebSocket auth. */
@Component
public class AccessResolver {
    private final AppUser.Repo users;
    private final Outlet.Repo outlets;

    public AccessResolver(AppUser.Repo users, Outlet.Repo outlets) {
        this.users = users;
        this.outlets = outlets;
    }

    public static class OutletDenied extends RuntimeException {}

    /** null when the user is gone/deactivated; throws OutletDenied when the outlet is not theirs. */
    public Ctx resolve(UUID userId, String outletHeader) {
        AppUser u = users.findById(userId).filter(x -> x.active).orElse(null);
        if (u == null) return null;
        var outletIds = u.role == Role.OWNER ? null : new HashSet<>(users.outletIds(u.id));
        UUID outlet = null;
        if (outletHeader != null && !outletHeader.isBlank()) {
            try { outlet = UUID.fromString(outletHeader.trim()); } catch (IllegalArgumentException e) { throw new OutletDenied(); }
            boolean allowed = outletIds == null ? outlets.existsByIdAndTenantId(outlet, u.tenantId) : outletIds.contains(outlet);
            if (!allowed) throw new OutletDenied();
        }
        return new Ctx(u.id, u.tenantId, u.name, u.role, u.permissions(), outletIds, outlet);
    }
}
