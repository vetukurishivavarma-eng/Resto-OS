package com.restaurantos.setup;

import com.restaurantos.auth.*;
import com.restaurantos.common.ApiException;
import com.restaurantos.kitchen.Station;
import com.restaurantos.menu.FoodType;
import com.restaurantos.menu.MenuCategory;
import com.restaurantos.menu.MenuItem;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.util.*;

/** First-run wizard: one submit creates outlet, tax, menu, staff and tables. */
@RestController
@RequestMapping("/api/onboarding")
public class OnboardingController {
    private final Restaurant.Repo restaurants;
    private final Outlet.Repo outlets;
    private final TaxConfiguration.Repo taxes;
    private final MenuCategory.Repo categories;
    private final MenuItem.Repo items;
    private final AppUser.Repo users;
    private final SeatingArea.Repo areas;
    private final DiningTable.Repo tables;
    private final PasswordEncoder encoder;
    private final AuthService auth;

    public OnboardingController(Restaurant.Repo restaurants, Outlet.Repo outlets, TaxConfiguration.Repo taxes, MenuCategory.Repo categories,
                                MenuItem.Repo items, AppUser.Repo users, SeatingArea.Repo areas, DiningTable.Repo tables,
                                PasswordEncoder encoder, AuthService auth) {
        this.restaurants = restaurants;
        this.outlets = outlets;
        this.taxes = taxes;
        this.categories = categories;
        this.items = items;
        this.users = users;
        this.areas = areas;
        this.tables = tables;
        this.encoder = encoder;
        this.auth = auth;
    }

    public record TaxSetup(@NotBlank String name, @NotNull @DecimalMin("0") @DecimalMax("100") BigDecimal ratePct, boolean inclusive, boolean splitCgstSgst) {}
    public record ItemSetup(@NotBlank @Size(max = 120) String name, @NotBlank String category, @NotNull @PositiveOrZero BigDecimal price, FoodType foodType, Station station) {}
    public record StaffSetup(@NotBlank String name, @NotBlank @Size(min = 3) @Pattern(regexp = "^[A-Za-z0-9._@-]+$") String username,
                             @NotBlank @Size(min = 6) String password, @NotNull Role role) {}
    public record TablesSetup(@Size(max = 10) String prefix, @Min(0) @Max(100) int count, @Min(1) @Max(50) int seats, @Size(max = 80) String areaName) {}

    public record Req(@Valid @NotNull SetupController.RestaurantReq restaurant, @Valid @NotNull SetupController.OutletReq outlet,
                      @Valid @NotNull TaxSetup tax, @Size(max = 30) List<@NotBlank @Size(max = 80) String> categories,
                      @Size(max = 200) List<@Valid ItemSetup> items, @Size(max = 50) List<@Valid StaffSetup> staff, @Valid TablesSetup tables) {}

    @PostMapping @Transactional
    public AuthService.Me complete(@Valid @RequestBody Req r) {
        Ctx ctx = Ctx.get();
        if (ctx.role() != Role.OWNER) throw ApiException.forbidden("Only the owner can set up the restaurant");
        Restaurant rest = restaurants.findByTenantId(ctx.tenantId()).orElseThrow();
        if (rest.onboardingComplete) throw ApiException.conflict("Setup is already complete");
        SetupController.apply(rest, r.restaurant());
        rest.onboardingComplete = true;

        var o = new Outlet();
        o.tenantId = ctx.tenantId();
        o.restaurantId = rest.id;
        SetupController.apply(o, r.outlet());
        outlets.save(o);

        var t = new TaxConfiguration();
        t.tenantId = ctx.tenantId();
        t.name = r.tax().name().trim();
        t.ratePct = r.tax().ratePct();
        t.inclusive = r.tax().inclusive();
        t.splitCgstSgst = r.tax().splitCgstSgst();
        t.isDefault = true;
        taxes.save(t);

        Map<String, MenuCategory> cats = new LinkedHashMap<>();
        List<String> names = new ArrayList<>(Optional.ofNullable(r.categories()).orElse(List.of()));
        Optional.ofNullable(r.items()).orElse(List.of()).forEach(i -> names.add(i.category()));
        for (String n : names) {
            String key = n.trim().toLowerCase();
            if (cats.containsKey(key)) continue;
            var c = new MenuCategory();
            c.tenantId = ctx.tenantId();
            c.name = n.trim();
            c.sortOrder = cats.size();
            cats.put(key, categories.save(c));
        }
        int sort = 0;
        for (var i : Optional.ofNullable(r.items()).orElse(List.of())) {
            var m = new MenuItem();
            m.tenantId = ctx.tenantId();
            m.categoryId = cats.get(i.category().trim().toLowerCase()).id;
            m.name = i.name().trim();
            m.price = i.price();
            if (i.foodType() != null) m.foodType = i.foodType();
            if (i.station() != null) m.station = i.station();
            m.sortOrder = sort++;
            items.save(m);
        }

        Set<String> seen = new HashSet<>();
        for (var s : Optional.ofNullable(r.staff()).orElse(List.of())) {
            if (s.role() == Role.OWNER) throw ApiException.bad("Add staff with a staff role, not owner");
            String uname = s.username().trim().toLowerCase();
            if (!seen.add(uname) || users.existsByUsernameIgnoreCase(uname)) throw ApiException.conflict("Username " + uname + " is taken");
            var u = new AppUser();
            u.tenantId = ctx.tenantId();
            u.name = s.name().trim();
            u.username = uname;
            u.passwordHash = encoder.encode(s.password());
            u.role = s.role();
            users.save(u);
            users.flush();
            users.addOutlet(u.id, o.id);
        }

        var ts = r.tables();
        if (ts != null && ts.count() > 0) {
            UUID areaId = null;
            if (ts.areaName() != null && !ts.areaName().isBlank()) {
                var a = new SeatingArea();
                a.tenantId = ctx.tenantId();
                a.outletId = o.id;
                a.name = ts.areaName().trim();
                areaId = areas.save(a).id;
            }
            String prefix = ts.prefix() == null || ts.prefix().isBlank() ? "T" : ts.prefix().trim();
            for (int n = 1; n <= ts.count(); n++) {
                var d = new DiningTable();
                d.tenantId = ctx.tenantId();
                d.outletId = o.id;
                d.areaId = areaId;
                d.label = prefix + n;
                d.seats = ts.seats();
                d.sortOrder = n;
                tables.save(d);
            }
        }
        restaurants.save(rest);
        restaurants.flush();
        return auth.me(ctx.userId());
    }
}
