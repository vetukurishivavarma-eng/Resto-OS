package com.restaurantos.auth;

import com.restaurantos.common.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.context.SecurityContextHolder;

import java.util.Set;
import java.util.UUID;

/**
 * Who is calling and in which outlet. Built per request by {@link JwtFilter} from the database,
 * so a deactivated user or a revoked permission takes effect immediately.
 * outletIds == null means "every outlet of the tenant" (owners).
 */
public record Ctx(UUID userId, UUID tenantId, String name, Role role, Set<Perm> perms, Set<UUID> outletIds, UUID outletId) {

    public static Ctx get() {
        var auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || !(auth.getPrincipal() instanceof Ctx c))
            throw new ApiException(HttpStatus.UNAUTHORIZED, "UNAUTHENTICATED", "Please log in");
        return c;
    }

    /** The outlet chosen by the client (X-Outlet-Id header), already checked for access. */
    public UUID outlet() {
        if (outletId == null) throw ApiException.bad("Choose an outlet first");
        return outletId;
    }

    public boolean can(Perm p) { return perms.contains(p); }

    public void require(Perm p) {
        if (!can(p)) throw ApiException.forbidden("You don't have permission to do this. Ask a manager.");
    }
}
