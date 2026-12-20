package com.restaurantos.auth;

import com.restaurantos.common.ApiException;
import com.restaurantos.setup.Outlet;
import com.restaurantos.setup.Restaurant;
import com.restaurantos.setup.Tenant;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.*;

@Service
public class AuthService {
    private static final SecureRandom RANDOM = new SecureRandom();
    private final AppUser.Repo users;
    private final RefreshToken.Repo refreshTokens;
    private final Tenant.Repo tenants;
    private final Restaurant.Repo restaurants;
    private final Outlet.Repo outlets;
    private final PasswordEncoder encoder;
    private final JwtService jwt;
    private final LoginRateLimiter limiter;
    private final Duration refreshTtl;

    public AuthService(AppUser.Repo users, RefreshToken.Repo refreshTokens, Tenant.Repo tenants, Restaurant.Repo restaurants, Outlet.Repo outlets,
                       PasswordEncoder encoder, JwtService jwt, LoginRateLimiter limiter, @Value("${app.refresh-token-days}") long days) {
        this.users = users;
        this.refreshTokens = refreshTokens;
        this.tenants = tenants;
        this.restaurants = restaurants;
        this.outlets = outlets;
        this.encoder = encoder;
        this.jwt = jwt;
        this.limiter = limiter;
        this.refreshTtl = Duration.ofDays(days);
    }

    public record OutletRef(UUID id, String name) {}
    public record RestaurantRef(String name, String restaurantType, String currency, boolean onboardingComplete, Instant trialEndsAt) {}
    public record Me(UUID id, String name, String username, Role role, Set<Perm> permissions, String kitchenStation,
                     RestaurantRef restaurant, List<OutletRef> outlets) {}
    public record Tokens(String accessToken, String refreshToken, long expiresIn, Me user) {}

    @Transactional
    public Tokens login(String username, String password, String ip) {
        limiter.check(ip, username);
        AppUser u = users.findByUsernameIgnoreCase(username.trim()).orElse(null);
        if (u == null || !u.active || !encoder.matches(password, u.passwordHash))
            throw new ApiException(HttpStatus.UNAUTHORIZED, "BAD_LOGIN", "Wrong username or password");
        u.lastLoginAt = Instant.now();
        return tokens(u);
    }

    @Transactional
    public Tokens signup(String restaurantName, String ownerName, String username, String password) {
        if (users.existsByUsernameIgnoreCase(username.trim())) throw ApiException.conflict("That username is taken");
        var t = new Tenant();
        t.name = restaurantName.trim();
        t.trialEndsAt = Instant.now().plus(java.time.Duration.ofDays(14));
        tenants.save(t);
        var r = new Restaurant();
        r.tenantId = t.id;
        r.name = restaurantName.trim();
        restaurants.save(r);
        var u = new AppUser();
        u.tenantId = t.id;
        u.name = ownerName.trim();
        u.username = username.trim().toLowerCase();
        u.passwordHash = encoder.encode(password);
        u.role = Role.OWNER;
        u.lastLoginAt = Instant.now();
        users.save(u);
        return tokens(u);
    }

    /** Rotating refresh tokens; reuse of a revoked token revokes the whole family (likely theft). */
    @Transactional(noRollbackFor = ApiException.class)
    public Tokens refresh(String raw) {
        var t = refreshTokens.findByTokenHash(hash(raw)).orElseThrow(AuthService::expired);
        if (t.revoked) {
            refreshTokens.revokeAll(t.userId);
            throw expired();
        }
        if (t.expiresAt.isBefore(Instant.now())) throw expired();
        t.revoked = true;
        AppUser u = users.findById(t.userId).filter(x -> x.active).orElseThrow(AuthService::expired);
        return tokens(u);
    }

    @Transactional
    public void logout(String raw) {
        if (raw != null) refreshTokens.findByTokenHash(hash(raw)).ifPresent(t -> t.revoked = true);
    }

    @Transactional(readOnly = true)
    public Me me(UUID userId) {
        AppUser u = users.findById(userId).orElseThrow(AuthService::expired);
        var rest = restaurants.findByTenantId(u.tenantId).orElseThrow();
        var all = outlets.findByTenantIdOrderByCreatedAt(u.tenantId).stream().filter(o -> o.active);
        if (u.role != Role.OWNER) {
            var mine = new HashSet<>(users.outletIds(u.id));
            all = all.filter(o -> mine.contains(o.id));
        }
        return new Me(u.id, u.name, u.username, u.role, u.permissions(), u.kitchenStation,
                new RestaurantRef(rest.name, rest.restaurantType, rest.currency, rest.onboardingComplete,
                        tenants.findById(u.tenantId).map(t -> t.trialEndsAt).orElse(null)),
                all.map(o -> new OutletRef(o.id, o.name)).toList());
    }

    private Tokens tokens(AppUser u) {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        String raw = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        var t = new RefreshToken();
        t.userId = u.id;
        t.tokenHash = hash(raw);
        t.expiresAt = Instant.now().plus(refreshTtl);
        refreshTokens.save(t);
        return new Tokens(jwt.issue(u), raw, jwt.ttlSeconds(), me(u.id));
    }

    static String hash(String raw) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(raw.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private static ApiException expired() {
        return new ApiException(HttpStatus.UNAUTHORIZED, "SESSION_EXPIRED", "Your session has ended. Please log in again.");
    }
}
