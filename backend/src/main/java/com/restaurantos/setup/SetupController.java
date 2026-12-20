package com.restaurantos.setup;

import com.restaurantos.audit.AuditLog;
import com.restaurantos.auth.Ctx;
import com.restaurantos.auth.Perm;
import com.restaurantos.auth.Role;
import com.restaurantos.common.ApiException;
import com.restaurantos.orders.Order;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalTime;
import java.util.HashSet;
import java.util.List;
import java.util.UUID;

/** Restaurant profile, outlets, taxes, seating areas and tables. */
@RestController
@RequestMapping("/api")
public class SetupController {
    public static final String GSTIN = "^$|^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$";

    private final Restaurant.Repo restaurants;
    private final Outlet.Repo outlets;
    private final TaxConfiguration.Repo taxes;
    private final SeatingArea.Repo areas;
    private final DiningTable.Repo tables;
    private final Order.Repo orders;
    private final AuditLog.Audit audit;
    private final com.restaurantos.auth.AppUser.Repo users;

    public SetupController(Restaurant.Repo restaurants, Outlet.Repo outlets, TaxConfiguration.Repo taxes, SeatingArea.Repo areas,
                           DiningTable.Repo tables, Order.Repo orders, AuditLog.Audit audit, com.restaurantos.auth.AppUser.Repo users) {
        this.users = users;
        this.restaurants = restaurants;
        this.outlets = outlets;
        this.taxes = taxes;
        this.areas = areas;
        this.tables = tables;
        this.orders = orders;
        this.audit = audit;
    }

    // ---------- restaurant ----------

    public record RestaurantReq(@NotBlank @Size(max = 160) String name, @Size(max = 40) String restaurantType, @Size(max = 200) String legalName,
                                @Pattern(regexp = GSTIN, message = "GSTIN looks wrong (15 characters, e.g. 36ABCDE1234F1Z5)") String gstin,
                                @Size(max = 20) String fssaiNo, @Pattern(regexp = "^[A-Z]{3}$") String currency,
                                @Size(max = 20) String phone, @Size(max = 160) String email,
                                @Pattern(regexp = "^$|^https://.+", message = "Paste the full https:// review link") @Size(max = 400) String googleReviewUrl) {}

    @GetMapping("/restaurant")
    public Restaurant restaurant() { return restaurants.findByTenantId(Ctx.get().tenantId()).orElseThrow(); }

    @PutMapping("/restaurant") @Transactional
    public Restaurant updateRestaurant(@Valid @RequestBody RestaurantReq r) {
        Ctx ctx = Ctx.get();
        ctx.require(Perm.SETUP_MANAGE);
        Restaurant x = restaurants.findByTenantId(ctx.tenantId()).orElseThrow();
        apply(x, r);
        audit.log(ctx, "RESTAURANT_UPDATED", "Restaurant", x.id, "GSTIN " + x.gstin);
        return x;
    }

    static void apply(Restaurant x, RestaurantReq r) {
        x.name = r.name().trim();
        if (r.restaurantType() != null) x.restaurantType = r.restaurantType();
        x.legalName = blank(r.legalName());
        x.gstin = blank(r.gstin());
        x.fssaiNo = blank(r.fssaiNo());
        if (r.currency() != null) x.currency = r.currency();
        x.phone = blank(r.phone());
        x.email = blank(r.email());
        x.googleReviewUrl = blank(r.googleReviewUrl());
    }

    // ---------- outlets ----------

    public record OutletReq(@NotBlank @Size(max = 160) String name, @Size(max = 400) String address, @Size(max = 80) String city,
                            @Pattern(regexp = "^$|^[0-9]{2}$", message = "Two-digit GST state code, e.g. 36") String stateCode,
                            @Size(max = 20) String phone, @Pattern(regexp = GSTIN, message = "GSTIN looks wrong") String gstin,
                            LocalTime opensAt, LocalTime closesAt, @DecimalMin("0") @DecimalMax("20") BigDecimal serviceChargePct, Boolean roundOff,
                            @Pattern(regexp = "^[A-Z0-9]{1,8}$", message = "1-8 capital letters or digits") String invoicePrefix,
                            @Size(max = 400) String receiptHeader, @Size(max = 400) String receiptFooter, Boolean active,
                            @DecimalMin("0") @DecimalMax("60") BigDecimal swiggyCommissionPct, @DecimalMin("0") @DecimalMax("60") BigDecimal zomatoCommissionPct,
                            @Min(1) @Max(120) Integer waitCallMin, @Min(1) @Max(120) Integer waitOrderMin, @Min(1) @Max(120) Integer waitFoodMin,
                            @Min(1) @Max(120) Integer waitServeMin, @Min(1) @Max(120) Integer waitBillMin,
                            @Pattern(regexp = "^$|^[\\w.\\-]{2,64}@[a-zA-Z]{2,20}$", message = "UPI ID looks wrong, e.g. name@okicici") String upiId, Boolean onlineOrdering) {}

    @GetMapping("/outlets")
    public List<Outlet> outlets() {
        Ctx ctx = Ctx.get();
        return outlets.findByTenantIdOrderByCreatedAt(ctx.tenantId()).stream()
                .filter(o -> ctx.outletIds() == null || ctx.outletIds().contains(o.id)).toList();
    }

    @PostMapping("/outlets") @Transactional
    public Outlet createOutlet(@Valid @RequestBody OutletReq r) {
        Ctx ctx = Ctx.get();
        ctx.require(Perm.SETUP_MANAGE);
        var o = new Outlet();
        o.tenantId = ctx.tenantId();
        o.restaurantId = restaurants.findByTenantId(ctx.tenantId()).orElseThrow().id;
        apply(o, r);
        outlets.save(o);
        audit.log(ctx, "OUTLET_CREATED", "Outlet", o.id, o.name);
        return o;
    }

    @PutMapping("/outlets/{id}") @Transactional
    public Outlet updateOutlet(@PathVariable UUID id, @Valid @RequestBody OutletReq r) {
        Ctx ctx = Ctx.get();
        ctx.require(Perm.SETUP_MANAGE);
        var o = outlets.findByIdAndTenantId(id, ctx.tenantId()).orElseThrow(() -> ApiException.notFound("Outlet"));
        apply(o, r);
        return o;
    }

    static void apply(Outlet o, OutletReq r) {
        o.name = r.name().trim();
        o.address = blank(r.address());
        o.city = blank(r.city());
        o.stateCode = blank(r.stateCode());
        o.phone = blank(r.phone());
        o.gstin = blank(r.gstin());
        o.opensAt = r.opensAt();
        o.closesAt = r.closesAt();
        if (r.serviceChargePct() != null) o.serviceChargePct = r.serviceChargePct();
        if (r.roundOff() != null) o.roundOff = r.roundOff();
        if (r.invoicePrefix() != null) o.invoicePrefix = r.invoicePrefix();
        o.receiptHeader = blank(r.receiptHeader());
        if (r.receiptFooter() != null) o.receiptFooter = blank(r.receiptFooter());
        if (r.active() != null) o.active = r.active();
        if (r.swiggyCommissionPct() != null) o.swiggyCommissionPct = r.swiggyCommissionPct();
        if (r.zomatoCommissionPct() != null) o.zomatoCommissionPct = r.zomatoCommissionPct();
        if (r.waitCallMin() != null) o.waitCallMin = r.waitCallMin();
        if (r.waitOrderMin() != null) o.waitOrderMin = r.waitOrderMin();
        if (r.waitFoodMin() != null) o.waitFoodMin = r.waitFoodMin();
        if (r.waitServeMin() != null) o.waitServeMin = r.waitServeMin();
        if (r.waitBillMin() != null) o.waitBillMin = r.waitBillMin();
        if (r.upiId() != null) o.upiId = blank(r.upiId());
        if (r.onlineOrdering() != null) o.onlineOrdering = r.onlineOrdering();
    }

    // ---------- taxes ----------

    public record TaxReq(@NotBlank @Size(max = 80) String name, @NotNull @DecimalMin("0") @DecimalMax("100") BigDecimal ratePct,
                         boolean inclusive, boolean splitCgstSgst, boolean isDefault, Boolean active) {}

    @GetMapping("/taxes")
    public List<TaxConfiguration> taxes() { return taxes.findByTenantIdOrderByName(Ctx.get().tenantId()); }

    @PostMapping("/taxes") @Transactional
    public TaxConfiguration createTax(@Valid @RequestBody TaxReq r) { return saveTax(null, r); }

    @PutMapping("/taxes/{id}") @Transactional
    public TaxConfiguration updateTax(@PathVariable UUID id, @Valid @RequestBody TaxReq r) { return saveTax(id, r); }

    private TaxConfiguration saveTax(UUID id, TaxReq r) {
        Ctx ctx = Ctx.get();
        ctx.require(Perm.SETUP_MANAGE);
        var t = id == null ? new TaxConfiguration() : taxes.findByIdAndTenantId(id, ctx.tenantId()).orElseThrow(() -> ApiException.notFound("Tax"));
        if (r.isDefault()) taxes.findByTenantIdOrderByName(ctx.tenantId()).forEach(x -> x.isDefault = false);
        t.tenantId = ctx.tenantId();
        t.name = r.name().trim();
        t.ratePct = r.ratePct();
        t.inclusive = r.inclusive();
        t.splitCgstSgst = r.splitCgstSgst();
        t.isDefault = r.isDefault();
        if (r.active() != null) t.active = r.active();
        taxes.save(t);
        audit.log(ctx, "TAX_SAVED", "TaxConfiguration", t.id, t.name + " " + t.ratePct + "% inclusive=" + t.inclusive);
        return t;
    }

    // ---------- seating areas + tables (current outlet) ----------

    public record AreaReq(@NotBlank @Size(max = 80) String name, Integer sortOrder) {}

    public record TableReq(@NotBlank @Size(max = 20) String label, @Min(1) @Max(50) Integer seats, UUID areaId, Integer sortOrder, UUID waiterId) {}

    public record BulkTablesReq(@NotBlank @Size(max = 10) String prefix, @Min(1) @Max(100) int count, @Min(1) @Max(50) int seats, UUID areaId) {}

    @GetMapping("/areas")
    public List<SeatingArea> areas() { return areas.findByOutletIdOrderBySortOrderAscNameAsc(Ctx.get().outlet()); }

    @PostMapping("/areas") @Transactional
    public SeatingArea createArea(@Valid @RequestBody AreaReq r) {
        Ctx ctx = Ctx.get();
        ctx.require(Perm.SETUP_MANAGE);
        var a = new SeatingArea();
        a.tenantId = ctx.tenantId();
        a.outletId = ctx.outlet();
        a.name = r.name().trim();
        if (r.sortOrder() != null) a.sortOrder = r.sortOrder();
        return areas.save(a);
    }

    @PutMapping("/areas/{id}") @Transactional
    public SeatingArea updateArea(@PathVariable UUID id, @Valid @RequestBody AreaReq r) {
        Ctx ctx = Ctx.get();
        ctx.require(Perm.SETUP_MANAGE);
        var a = areas.findByIdAndOutletId(id, ctx.outlet()).orElseThrow(() -> ApiException.notFound("Area"));
        a.name = r.name().trim();
        if (r.sortOrder() != null) a.sortOrder = r.sortOrder();
        return a;
    }

    @DeleteMapping("/areas/{id}") @Transactional
    public void deleteArea(@PathVariable UUID id) {
        Ctx ctx = Ctx.get();
        ctx.require(Perm.SETUP_MANAGE);
        areas.delete(areas.findByIdAndOutletId(id, ctx.outlet()).orElseThrow(() -> ApiException.notFound("Area"))); // tables keep, area_id -> null
    }

    @GetMapping("/tables")
    public List<DiningTable> tables() { return tables.findByOutletIdAndActiveTrueOrderBySortOrderAscLabelAsc(Ctx.get().outlet()); }

    @PostMapping("/tables") @Transactional
    public DiningTable createTable(@Valid @RequestBody TableReq r) {
        Ctx ctx = Ctx.get();
        ctx.require(Perm.SETUP_MANAGE);
        var t = new DiningTable();
        t.tenantId = ctx.tenantId();
        t.outletId = ctx.outlet();
        return tables.save(apply(ctx, t, r));
    }

    @PostMapping("/tables/bulk") @Transactional
    public List<DiningTable> bulkTables(@Valid @RequestBody BulkTablesReq r) {
        Ctx ctx = Ctx.get();
        ctx.require(Perm.SETUP_MANAGE);
        var existing = new HashSet<>(tables.findByOutletIdAndActiveTrueOrderBySortOrderAscLabelAsc(ctx.outlet()).stream().map(t -> t.label).toList());
        var made = new java.util.ArrayList<DiningTable>();
        for (int n = 1; made.size() < r.count() && n < 1000; n++) {
            String label = r.prefix().trim() + n;
            if (existing.contains(label)) continue;
            var t = new DiningTable();
            t.tenantId = ctx.tenantId();
            t.outletId = ctx.outlet();
            made.add(tables.save(apply(ctx, t, new TableReq(label, r.seats(), r.areaId(), n, null))));
        }
        return made;
    }

    @PutMapping("/tables/{id}") @Transactional
    public DiningTable updateTable(@PathVariable UUID id, @Valid @RequestBody TableReq r) {
        Ctx ctx = Ctx.get();
        ctx.require(Perm.SETUP_MANAGE);
        return apply(ctx, tables.findByIdAndOutletId(id, ctx.outlet()).orElseThrow(() -> ApiException.notFound("Table")), r);
    }

    @DeleteMapping("/tables/{id}") @Transactional
    public void deleteTable(@PathVariable UUID id) {
        Ctx ctx = Ctx.get();
        ctx.require(Perm.SETUP_MANAGE);
        var t = tables.findByIdAndOutletId(id, ctx.outlet()).orElseThrow(() -> ApiException.notFound("Table"));
        if (!orders.openForTable(t.id).isEmpty()) throw ApiException.conflict("Table " + t.label + " has a running order");
        t.active = false; // kept for order history
        t.label = t.label + "~" + t.id.toString().substring(0, 4);
    }

    private DiningTable apply(Ctx ctx, DiningTable t, TableReq r) {
        if (r.areaId() != null) areas.findByIdAndOutletId(r.areaId(), ctx.outlet()).orElseThrow(() -> ApiException.bad("Unknown area"));
        t.label = r.label().trim();
        if (r.seats() != null) t.seats = r.seats();
        t.areaId = r.areaId();
        if (r.sortOrder() != null) t.sortOrder = r.sortOrder();
        if (r.waiterId() != null) users.findById(r.waiterId()).filter(u -> u.tenantId.equals(ctx.tenantId())).orElseThrow(() -> ApiException.bad("Unknown waiter"));
        t.waiterId = r.waiterId();
        return t;
    }

    static String blank(String s) { return s == null || s.isBlank() ? null : s.trim(); }

    // owner-only guard reused by staff management
    static void ownerOnlyForOwners(Ctx ctx, Role target) {
        if (target == Role.OWNER && ctx.role() != Role.OWNER) throw ApiException.forbidden("Only an owner can change an owner account");
    }
}
