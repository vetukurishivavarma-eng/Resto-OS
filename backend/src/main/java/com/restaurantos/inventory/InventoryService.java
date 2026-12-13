package com.restaurantos.inventory;

import com.restaurantos.audit.AuditLog;
import com.restaurantos.auth.Ctx;
import com.restaurantos.auth.Perm;
import com.restaurantos.common.ApiException;
import com.restaurantos.realtime.Live;
import com.restaurantos.setup.Outlet;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.*;

/**
 * Stock, recipes and the movement ledger. All stock changes go through {@link #move}, which updates the
 * outlet's running balance and appends a ledger row in the same statement pair (inside the caller's transaction).
 */
@Service
public class InventoryService {
    public enum MoveType { OPENING, PURCHASE, CONSUMPTION, WASTAGE, ADJUSTMENT, COUNT, TRANSFER_IN, TRANSFER_OUT }
    public enum WasteReason { SPOILED, EXPIRED, OVERCOOKED, DROPPED, RETURNED, OTHER }

    private final JdbcClient db;
    private final Ingredient.Repo ingredients;
    private final Outlet.Repo outlets;
    private final AuditLog.Audit audit;
    private final Live.Publisher live;
    private final ZoneId zone;

    public InventoryService(JdbcClient db, Ingredient.Repo ingredients, Outlet.Repo outlets, AuditLog.Audit audit, Live.Publisher live,
                            @Value("${app.timezone}") String zone) {
        this.db = db;
        this.ingredients = ingredients;
        this.outlets = outlets;
        this.audit = audit;
        this.live = live;
        this.zone = ZoneId.of(zone);
    }

    private static final int SCALE = 4;
    static BigDecimal money(BigDecimal v) { return v.setScale(2, RoundingMode.HALF_UP); }

    // ------------------------------------------------------------------ ledger

    /** The only way stock changes. qty is signed (+ in, - out). Returns the new balance. */
    public BigDecimal move(UUID tenantId, UUID outletId, UUID ingredientId, MoveType type, BigDecimal qty, BigDecimal unitCost,
                           String reason, String sourceType, UUID sourceId, UUID userId) {
        BigDecimal balance = db.sql("""
                        insert into stock(id, tenant_id, outlet_id, ingredient_id, quantity) values (:id, :t, :o, :i, :q)
                        on conflict (outlet_id, ingredient_id) do update set quantity = stock.quantity + excluded.quantity, updated_at = now()
                        returning quantity""")
                .param("id", UUID.randomUUID()).param("t", tenantId).param("o", outletId).param("i", ingredientId).param("q", qty)
                .query(BigDecimal.class).single();
        db.sql("""
                        insert into stock_movement(id, tenant_id, outlet_id, ingredient_id, type, quantity, unit_cost, balance_after, reason, source_type, source_id, user_id)
                        values (:id, :t, :o, :i, :type, :q, :cost, :bal, :reason, :st, :sid, :u)""")
                .param("id", UUID.randomUUID()).param("t", tenantId).param("o", outletId).param("i", ingredientId).param("type", type.name())
                .param("q", qty).param("cost", unitCost).param("bal", balance).param("reason", reason).param("st", sourceType)
                .param("sid", sourceId).param("u", userId).update();
        return balance;
    }

    private record Use(UUID ingredientId, BigDecimal quantity, BigDecimal unitCost) {}

    /**
     * Deducts the ingredients of a completed order from its outlet's stock: once. A size's own recipe wins over the dish recipe.
     * Safe to call again for the same order (retries, offline re-sync): the second call finds the existing rows and does nothing,
     * and the unique index uq_consumption_once rejects any concurrent duplicate.
     */
    @Transactional
    public void consumeForOrder(UUID tenantId, UUID outletId, UUID orderId, UUID userId) {
        if (Boolean.TRUE.equals(db.sql("select exists(select 1 from stock_movement where type = 'CONSUMPTION' and source_id = :id)")
                .param("id", orderId).query(Boolean.class).single())) return;
        List<Use> uses = db.sql("""
                        select ri.ingredient_id, sum(oi.quantity * ri.quantity) qty, max(i.cost_per_unit) cost
                        from order_item oi
                        join recipe r on r.menu_item_id = oi.menu_item_id
                             and (r.variant_id = oi.variant_id
                                  or (r.variant_id is null and not exists (select 1 from recipe r2 where r2.menu_item_id = oi.menu_item_id and r2.variant_id = oi.variant_id)))
                        join recipe_ingredient ri on ri.recipe_id = r.id
                        join ingredient i on i.id = ri.ingredient_id
                        where oi.order_id = :id and not oi.cancelled
                        group by ri.ingredient_id""")
                .param("id", orderId)
                .query((rs, n) -> new Use(rs.getObject(1, UUID.class), rs.getBigDecimal(2), rs.getBigDecimal(3))).list();
        for (Use u : uses) move(tenantId, outletId, u.ingredientId, MoveType.CONSUMPTION, u.quantity.negate(), u.unitCost, null, "ORDER", orderId, userId);
        if (!uses.isEmpty()) live.send(outletId, "inventory", null);
    }

    // ------------------------------------------------------------------ ingredients

    public record IngredientReq(@NotBlank @Size(max = 120) String name, @NotNull Ingredient.Unit unit, @Size(max = 60) String category,
                                @NotNull @DecimalMin("0") BigDecimal costPerUnit, @DecimalMin("0") BigDecimal minQuantity,
                                @DecimalMin("0") BigDecimal openingQuantity) {}

    @Transactional
    public Ingredient saveIngredient(Ctx ctx, UUID id, IngredientReq r) {
        ctx.require(Perm.INVENTORY_MANAGE);
        Ingredient i = id == null ? new Ingredient() : ingredient(ctx, id);
        if (id != null && i.unit != r.unit() && used(i.id))
            throw ApiException.bad("The unit can't change once the ingredient is in stock or in a recipe. Add a new ingredient instead.");
        BigDecimal oldCost = i.costPerUnit;
        i.tenantId = ctx.tenantId();
        i.name = r.name().trim();
        i.unit = r.unit();
        i.category = blank(r.category());
        i.costPerUnit = r.costPerUnit().setScale(SCALE, RoundingMode.HALF_UP);
        ingredients.saveAndFlush(i);
        if (id != null && oldCost.compareTo(i.costPerUnit) != 0) priceChange(ctx.tenantId(), i.id, null, null, oldCost, i.costPerUnit);
        if (r.minQuantity() != null) setMin(ctx, i.id, r.minQuantity());
        if (id == null && r.openingQuantity() != null && r.openingQuantity().signum() > 0)
            move(ctx.tenantId(), ctx.outlet(), i.id, MoveType.OPENING, r.openingQuantity(), i.costPerUnit, "Opening stock", null, null, ctx.userId());
        audit.log(ctx, id == null ? "INGREDIENT_CREATED" : "INGREDIENT_UPDATED", "ingredient", i.id, i.name);
        return i;
    }

    @Transactional
    public void archiveIngredient(Ctx ctx, UUID id) {
        ctx.require(Perm.INVENTORY_MANAGE);
        Ingredient i = ingredient(ctx, id);
        List<String> dishes = db.sql("""
                        select distinct m.name from recipe_ingredient ri join recipe r on r.id = ri.recipe_id join menu_item m on m.id = r.menu_item_id
                        where ri.ingredient_id = :i and m.active order by m.name""").param("i", id).query(String.class).list();
        if (!dishes.isEmpty()) throw ApiException.conflict("Used in recipes: " + String.join(", ", dishes) + ". Remove it from those recipes first.");
        i.active = false;
        ingredients.save(i);
        audit.log(ctx, "INGREDIENT_ARCHIVED", "ingredient", i.id, i.name);
    }

    public void priceChange(UUID tenantId, UUID ingredientId, UUID supplierId, UUID grnId, BigDecimal oldCost, BigDecimal newCost) {
        db.sql("insert into ingredient_price_change(id, tenant_id, ingredient_id, supplier_id, grn_id, old_cost, new_cost) values (:id, :t, :i, :s, :g, :o, :n)")
                .param("id", UUID.randomUUID()).param("t", tenantId).param("i", ingredientId).param("s", supplierId).param("g", grnId)
                .param("o", oldCost).param("n", newCost).update();
    }

    private boolean used(UUID ingredientId) {
        return Boolean.TRUE.equals(db.sql("select exists(select 1 from stock_movement where ingredient_id = :i) or exists(select 1 from recipe_ingredient where ingredient_id = :i)")
                .param("i", ingredientId).query(Boolean.class).single());
    }

    public Ingredient ingredient(Ctx ctx, UUID id) {
        return ingredients.findByIdAndTenantId(id, ctx.tenantId()).filter(i -> i.active).orElseThrow(() -> ApiException.notFound("Ingredient"));
    }

    private static String blank(String s) { return s == null || s.isBlank() ? null : s.trim(); }

    // ------------------------------------------------------------------ stock view

    public record Batch(String batchNo, LocalDate expiryDate, BigDecimal remaining, String grnNo) {}
    public record StockRow(UUID ingredientId, String name, Ingredient.Unit unit, String category, BigDecimal costPerUnit, BigDecimal quantity,
                           BigDecimal minQuantity, BigDecimal value, String status, BigDecimal avgDailyUse, BigDecimal daysLeft, List<Batch> batches) {}

    public List<StockRow> stock(Ctx ctx) {
        ctx.require(Perm.INVENTORY_MANAGE);
        return stockFor(ctx.tenantId(), ctx.outlet());
    }

    public List<StockRow> stockFor(UUID tenantId, UUID outletId) {
        Map<UUID, List<Batch>> batches = batches(outletId);
        return db.sql("""
                        select i.id, i.name, i.unit, i.category, i.cost_per_unit, coalesce(s.quantity, 0) qty, coalesce(s.min_quantity, 0) minq,
                               coalesce((select -sum(m.quantity) from stock_movement m where m.outlet_id = :o and m.ingredient_id = i.id
                                         and m.type = 'CONSUMPTION' and m.created_at > now() - interval '7 days'), 0) / 7 avg_daily
                        from ingredient i left join stock s on s.ingredient_id = i.id and s.outlet_id = :o
                        where i.tenant_id = :t and i.active order by i.category nulls last, i.name""")
                .param("o", outletId).param("t", tenantId)
                .query((rs, n) -> {
                    BigDecimal qty = rs.getBigDecimal("qty"), min = rs.getBigDecimal("minq"), cost = rs.getBigDecimal("cost_per_unit");
                    BigDecimal avg = rs.getBigDecimal("avg_daily").setScale(SCALE, RoundingMode.HALF_UP);
                    String status = qty.signum() <= 0 ? "OUT" : qty.compareTo(min) <= 0 ? "LOW" : "OK";
                    UUID id = rs.getObject("id", UUID.class);
                    return new StockRow(id, rs.getString("name"), Ingredient.Unit.valueOf(rs.getString("unit")), rs.getString("category"), cost, qty, min,
                            money(qty.max(BigDecimal.ZERO).multiply(cost)), status, avg,
                            avg.signum() > 0 ? qty.max(BigDecimal.ZERO).divide(avg, 1, RoundingMode.HALF_UP) : null, batches.getOrDefault(id, List.of()));
                }).list();
    }

    /**
     * Batches with an expiry date that are probably still on the shelf. Stock is assumed to be used oldest-first,
     * so what is on hand is matched to the newest deliveries.
     * ponytail: derived on read (no per-batch bookkeeping); store per-batch balances if exact batch tracing is ever required.
     */
    private Map<UUID, List<Batch>> batches(UUID outletId) {
        record Row(UUID ingredientId, BigDecimal qty, String batchNo, LocalDate expiry, String grnNo, BigDecimal onHand) {}
        List<Row> rows = db.sql("""
                        select gi.ingredient_id, gi.quantity, gi.batch_no, gi.expiry_date, g.grn_no, coalesce(s.quantity, 0) on_hand
                        from goods_receipt_item gi join goods_receipt g on g.id = gi.grn_id
                        left join stock s on s.outlet_id = g.outlet_id and s.ingredient_id = gi.ingredient_id
                        where g.outlet_id = :o and g.created_at > now() - interval '120 days'
                        order by gi.ingredient_id, g.created_at desc""")
                .param("o", outletId)
                .query((rs, n) -> new Row(rs.getObject(1, UUID.class), rs.getBigDecimal(2), rs.getString(3),
                        rs.getDate(4) == null ? null : rs.getDate(4).toLocalDate(), rs.getString(5), rs.getBigDecimal(6))).list();
        Map<UUID, List<Batch>> out = new HashMap<>();
        Map<UUID, BigDecimal> left = new HashMap<>();
        for (Row r : rows) {
            BigDecimal remaining = left.computeIfAbsent(r.ingredientId, k -> r.onHand.max(BigDecimal.ZERO));
            BigDecimal here = remaining.min(r.qty);
            left.put(r.ingredientId, remaining.subtract(here));
            if (here.signum() > 0 && r.expiry != null)
                out.computeIfAbsent(r.ingredientId, k -> new ArrayList<>()).add(new Batch(r.batchNo, r.expiry, here, r.grnNo));
        }
        out.values().forEach(l -> l.sort(Comparator.comparing(Batch::expiryDate)));
        return out;
    }

    @Transactional
    public void setMin(Ctx ctx, UUID ingredientId, BigDecimal min) {
        ctx.require(Perm.INVENTORY_MANAGE);
        ingredient(ctx, ingredientId);
        db.sql("""
                        insert into stock(id, tenant_id, outlet_id, ingredient_id, quantity, min_quantity) values (:id, :t, :o, :i, 0, :m)
                        on conflict (outlet_id, ingredient_id) do update set min_quantity = excluded.min_quantity, updated_at = now()""")
                .param("id", UUID.randomUUID()).param("t", ctx.tenantId()).param("o", ctx.outlet()).param("i", ingredientId).param("m", min).update();
    }

    // ------------------------------------------------------------------ adjustments, wastage, transfers, counts

    public record AdjustReq(@NotNull UUID ingredientId, @NotNull BigDecimal quantity, @NotBlank @Size(max = 200) String reason) {}

    @Transactional
    public BigDecimal adjust(Ctx ctx, AdjustReq r) {
        ctx.require(Perm.INVENTORY_MANAGE);
        if (r.quantity().signum() == 0) throw ApiException.bad("Enter how much to add or remove");
        Ingredient i = ingredient(ctx, r.ingredientId());
        BigDecimal bal = move(ctx.tenantId(), ctx.outlet(), i.id, MoveType.ADJUSTMENT, r.quantity(), i.costPerUnit, r.reason().trim(), null, null, ctx.userId());
        audit.log(ctx, "STOCK_ADJUSTED", "ingredient", i.id, i.name + " " + r.quantity().stripTrailingZeros().toPlainString() + " " + i.unit + ": " + r.reason());
        live.send(ctx.outlet(), "inventory", null);
        return bal;
    }

    public record WastageReq(UUID ingredientId, UUID menuItemId, UUID variantId, @NotNull @DecimalMin(value = "0", inclusive = false) BigDecimal quantity,
                             @NotNull WasteReason reason, @Size(max = 200) String note) {}

    /** Wastage of a raw ingredient, or of whole portions of a dish (expanded through its recipe). */
    @Transactional
    public Map<String, Object> wastage(Ctx ctx, WastageReq r) {
        ctx.require(Perm.INVENTORY_MANAGE);
        if ((r.ingredientId() == null) == (r.menuItemId() == null)) throw ApiException.bad("Choose an ingredient or a dish");
        UUID id = UUID.randomUUID();
        List<Use> uses;
        if (r.ingredientId() != null) {
            Ingredient i = ingredient(ctx, r.ingredientId());
            uses = List.of(new Use(i.id, r.quantity(), i.costPerUnit));
        } else {
            UUID recipeId = recipeFor(ctx.tenantId(), r.menuItemId(), r.variantId())
                    .orElseThrow(() -> ApiException.bad("This dish has no recipe yet, so its ingredients aren't known. Record the ingredients instead, or add a recipe."));
            uses = db.sql("select ri.ingredient_id, ri.quantity * :q, i.cost_per_unit from recipe_ingredient ri join ingredient i on i.id = ri.ingredient_id where ri.recipe_id = :r")
                    .param("q", r.quantity()).param("r", recipeId)
                    .query((rs, n) -> new Use(rs.getObject(1, UUID.class), rs.getBigDecimal(2), rs.getBigDecimal(3))).list();
        }
        BigDecimal cost = money(uses.stream().map(u -> u.quantity.multiply(u.unitCost)).reduce(BigDecimal.ZERO, BigDecimal::add));
        db.sql("""
                        insert into wastage_record(id, tenant_id, outlet_id, ingredient_id, menu_item_id, variant_id, quantity, reason, note, cost, user_id)
                        values (:id, :t, :o, :i, :m, :v, :q, :r, :n, :c, :u)""")
                .param("id", id).param("t", ctx.tenantId()).param("o", ctx.outlet()).param("i", r.ingredientId()).param("m", r.menuItemId())
                .param("v", r.variantId()).param("q", r.quantity()).param("r", r.reason().name()).param("n", blank(r.note())).param("c", cost).param("u", ctx.userId()).update();
        for (Use u : uses)
            move(ctx.tenantId(), ctx.outlet(), u.ingredientId, MoveType.WASTAGE, u.quantity.negate(), u.unitCost, r.reason().name(), "WASTAGE", id, ctx.userId());
        audit.log(ctx, "WASTAGE_RECORDED", "wastage", id, r.reason() + " ₹" + cost);
        live.send(ctx.outlet(), "inventory", null);
        return Map.of("id", id, "cost", cost);
    }

    public record WastageRow(UUID id, Instant createdAt, String itemName, String unit, BigDecimal quantity, String reason, String note, BigDecimal cost, String userName) {}

    public List<WastageRow> wastageList(Ctx ctx, int days) {
        ctx.require(Perm.INVENTORY_MANAGE);
        return db.sql("""
                        select w.id, w.created_at, coalesce(i.name, m.name || coalesce(' (' || v.name || ')', '')) item, coalesce(i.unit, 'PORTION') unit,
                               w.quantity, w.reason, w.note, w.cost, u.name
                        from wastage_record w left join ingredient i on i.id = w.ingredient_id left join menu_item m on m.id = w.menu_item_id
                        left join menu_variant v on v.id = w.variant_id left join app_user u on u.id = w.user_id
                        where w.outlet_id = :o and w.created_at > now() - make_interval(days => :d) order by w.created_at desc""")
                .param("o", ctx.outlet()).param("d", Math.clamp(days, 1, 366))
                .query((rs, n) -> new WastageRow(rs.getObject(1, UUID.class), rs.getTimestamp(2).toInstant(), rs.getString(3), rs.getString(4),
                        rs.getBigDecimal(5), rs.getString(6), rs.getString(7), rs.getBigDecimal(8), rs.getString(9))).list();
    }

    public record Line(@NotNull UUID ingredientId, @NotNull @DecimalMin("0") BigDecimal quantity) {}
    public record TransferReq(@NotNull UUID toOutletId, @NotEmpty List<@Valid Line> lines, @Size(max = 200) String note) {}

    @Transactional
    public UUID transfer(Ctx ctx, TransferReq r) {
        ctx.require(Perm.INVENTORY_MANAGE);
        UUID from = ctx.outlet(), to = r.toOutletId();
        if (from.equals(to)) throw ApiException.bad("Choose a different outlet to send stock to");
        Outlet target = outlets.findById(to).filter(o -> o.tenantId.equals(ctx.tenantId())).orElseThrow(() -> ApiException.notFound("Outlet"));
        if (ctx.outletIds() != null && !ctx.outletIds().contains(to)) throw ApiException.forbidden("You don't work at " + target.name);
        String fromName = outlets.findById(from).map(o -> o.name).orElse("");
        UUID id = UUID.randomUUID();
        for (Line l : r.lines()) {
            if (l.quantity().signum() == 0) continue;
            Ingredient i = ingredient(ctx, l.ingredientId());
            move(ctx.tenantId(), from, i.id, MoveType.TRANSFER_OUT, l.quantity().negate(), i.costPerUnit, "To " + target.name, "TRANSFER", id, ctx.userId());
            move(ctx.tenantId(), to, i.id, MoveType.TRANSFER_IN, l.quantity(), i.costPerUnit, "From " + fromName, "TRANSFER", id, ctx.userId());
        }
        audit.log(ctx, "STOCK_TRANSFERRED", "transfer", id, fromName + " → " + target.name + ", " + r.lines().size() + " items" + (r.note() == null ? "" : ": " + r.note()));
        live.send(from, "inventory", null);
        live.send(to, "inventory", null);
        return id;
    }

    public record CountLine(@NotNull UUID ingredientId, @NotNull @DecimalMin("0") BigDecimal counted) {}
    public record CountReq(@NotEmpty List<@Valid CountLine> lines, @Size(max = 200) String note) {}
    public record CountLineView(UUID ingredientId, String name, String unit, BigDecimal expected, BigDecimal counted, BigDecimal variance, BigDecimal varianceValue) {}
    public record CountView(UUID id, Instant createdAt, String note, String userName, BigDecimal varianceValue, List<CountLineView> lines) {}

    /** Physical stock count: the system's (theoretical) balance is compared with what was counted, and the difference is booked. */
    @Transactional
    public CountView count(Ctx ctx, CountReq r) {
        ctx.require(Perm.INVENTORY_MANAGE);
        UUID id = UUID.randomUUID();
        db.sql("insert into stock_count(id, tenant_id, outlet_id, note, user_id) values (:id, :t, :o, :n, :u)")
                .param("id", id).param("t", ctx.tenantId()).param("o", ctx.outlet()).param("n", blank(r.note())).param("u", ctx.userId()).update();
        BigDecimal total = BigDecimal.ZERO;
        for (CountLine l : r.lines()) {
            Ingredient i = ingredient(ctx, l.ingredientId());
            BigDecimal expected = db.sql("select quantity from stock where outlet_id = :o and ingredient_id = :i for update")
                    .param("o", ctx.outlet()).param("i", i.id).query(BigDecimal.class).optional().orElse(BigDecimal.ZERO);
            BigDecimal variance = l.counted().subtract(expected);
            if (variance.signum() != 0)
                move(ctx.tenantId(), ctx.outlet(), i.id, MoveType.COUNT, variance, i.costPerUnit, "Stock count", "COUNT", id, ctx.userId());
            db.sql("insert into stock_count_line(id, count_id, ingredient_id, expected, counted, unit_cost) values (:id, :c, :i, :e, :n, :u)")
                    .param("id", UUID.randomUUID()).param("c", id).param("i", i.id).param("e", expected).param("n", l.counted()).param("u", i.costPerUnit).update();
            total = total.add(variance.multiply(i.costPerUnit));
        }
        db.sql("update stock_count set variance_value = :v where id = :id").param("v", money(total)).param("id", id).update();
        audit.log(ctx, "STOCK_COUNTED", "stock_count", id, r.lines().size() + " items, variance ₹" + money(total));
        live.send(ctx.outlet(), "inventory", null);
        return countView(ctx, id);
    }

    public record CountSummary(UUID id, Instant createdAt, String note, String userName, int lines, BigDecimal varianceValue) {}

    public List<CountSummary> counts(Ctx ctx) {
        ctx.require(Perm.INVENTORY_MANAGE);
        return db.sql("""
                        select c.id, c.created_at, c.note, u.name, (select count(*) from stock_count_line l where l.count_id = c.id), c.variance_value
                        from stock_count c left join app_user u on u.id = c.user_id where c.outlet_id = :o order by c.created_at desc limit 50""")
                .param("o", ctx.outlet())
                .query((rs, n) -> new CountSummary(rs.getObject(1, UUID.class), rs.getTimestamp(2).toInstant(), rs.getString(3), rs.getString(4), rs.getInt(5), rs.getBigDecimal(6))).list();
    }

    public CountView countView(Ctx ctx, UUID id) {
        ctx.require(Perm.INVENTORY_MANAGE);
        var head = db.sql("select c.created_at, c.note, u.name, c.variance_value from stock_count c left join app_user u on u.id = c.user_id where c.id = :id and c.outlet_id = :o")
                .param("id", id).param("o", ctx.outlet())
                .query((rs, n) -> new Object[]{rs.getTimestamp(1).toInstant(), rs.getString(2), rs.getString(3), rs.getBigDecimal(4)}).optional()
                .orElseThrow(() -> ApiException.notFound("Stock count"));
        var lines = db.sql("""
                        select l.ingredient_id, i.name, i.unit, l.expected, l.counted, l.unit_cost from stock_count_line l join ingredient i on i.id = l.ingredient_id
                        where l.count_id = :id order by abs((l.counted - l.expected) * l.unit_cost) desc, i.name""")
                .param("id", id)
                .query((rs, n) -> {
                    BigDecimal v = rs.getBigDecimal(5).subtract(rs.getBigDecimal(4));
                    return new CountLineView(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getBigDecimal(4), rs.getBigDecimal(5), v, money(v.multiply(rs.getBigDecimal(6))));
                }).list();
        return new CountView(id, (Instant) head[0], (String) head[1], (String) head[2], (BigDecimal) head[3], lines);
    }

    public record MovementRow(UUID id, Instant createdAt, UUID ingredientId, String ingredientName, String unit, String type, BigDecimal quantity,
                              BigDecimal unitCost, BigDecimal balanceAfter, String reason, String sourceType, UUID sourceId, String userName) {}

    public List<MovementRow> movements(Ctx ctx, UUID ingredientId, String type, int days) {
        ctx.require(Perm.INVENTORY_MANAGE);
        return db.sql("""
                        select m.id, m.created_at, m.ingredient_id, i.name, i.unit, m.type, m.quantity, m.unit_cost, m.balance_after, m.reason, m.source_type, m.source_id, u.name
                        from stock_movement m join ingredient i on i.id = m.ingredient_id left join app_user u on u.id = m.user_id
                        where m.outlet_id = :o and m.created_at > now() - make_interval(days => :d)
                          and (cast(:i as uuid) is null or m.ingredient_id = :i) and (:type = '' or m.type = :type)
                        order by m.created_at desc, m.id limit 300""")
                .param("o", ctx.outlet()).param("d", Math.clamp(days, 1, 366)).param("i", ingredientId).param("type", type == null ? "" : type)
                .query((rs, n) -> new MovementRow(rs.getObject(1, UUID.class), rs.getTimestamp(2).toInstant(), rs.getObject(3, UUID.class), rs.getString(4),
                        rs.getString(5), rs.getString(6), rs.getBigDecimal(7), rs.getBigDecimal(8), rs.getBigDecimal(9), rs.getString(10), rs.getString(11),
                        rs.getObject(12, UUID.class), rs.getString(13))).list();
    }

    public record PricePoint(Instant at, BigDecimal oldCost, BigDecimal newCost, String supplierName) {}

    public List<PricePoint> priceHistory(Ctx ctx, UUID ingredientId) {
        ctx.require(Perm.INVENTORY_MANAGE);
        ingredient(ctx, ingredientId);
        return db.sql("""
                        select p.created_at, p.old_cost, p.new_cost, s.name from ingredient_price_change p left join supplier s on s.id = p.supplier_id
                        where p.ingredient_id = :i order by p.created_at desc limit 30""")
                .param("i", ingredientId)
                .query((rs, n) -> new PricePoint(rs.getTimestamp(1).toInstant(), rs.getBigDecimal(2), rs.getBigDecimal(3), rs.getString(4))).list();
    }

    // ------------------------------------------------------------------ recipes

    public Optional<UUID> recipeFor(UUID tenantId, UUID menuItemId, UUID variantId) {
        return db.sql("""
                        select id from recipe where tenant_id = :t and menu_item_id = :m and (variant_id = :v or variant_id is null)
                        order by variant_id nulls last limit 1""")
                .param("t", tenantId).param("m", menuItemId).param("v", variantId).query(UUID.class).optional();
    }

    public record RecipeLineView(UUID ingredientId, String name, String unit, BigDecimal quantity, BigDecimal cost) {}
    public record RecipeView(UUID id, UUID variantId, List<RecipeLineView> lines, BigDecimal cost) {}
    public record VariantRef(UUID id, String name, BigDecimal price) {}
    public record DishRecipes(UUID menuItemId, String name, String category, BigDecimal price, boolean taxInclusive, BigDecimal taxRatePct,
                              List<VariantRef> variants, List<RecipeView> recipes) {}

    /** Every active dish with its recipe(s) and current ingredient cost per portion. */
    public List<DishRecipes> recipes(Ctx ctx) {
        if (!ctx.can(Perm.INVENTORY_MANAGE)) ctx.require(Perm.MENU_MANAGE);
        UUID t = ctx.tenantId();
        Map<UUID, List<VariantRef>> variants = new HashMap<>();
        db.sql("select v.item_id, v.id, v.name, v.price from menu_variant v join menu_item m on m.id = v.item_id where m.tenant_id = :t order by v.sort_order")
                .param("t", t).query(rs -> { variants.computeIfAbsent(rs.getObject(1, UUID.class), k -> new ArrayList<>()).add(new VariantRef(rs.getObject(2, UUID.class), rs.getString(3), rs.getBigDecimal(4))); });
        Map<UUID, List<RecipeLineView>> lines = new HashMap<>();
        Map<UUID, Object[]> recipes = new LinkedHashMap<>();
        db.sql("""
                        select r.id, r.menu_item_id, r.variant_id, ri.ingredient_id, i.name, i.unit, ri.quantity, i.cost_per_unit
                        from recipe r left join recipe_ingredient ri on ri.recipe_id = r.id left join ingredient i on i.id = ri.ingredient_id
                        where r.tenant_id = :t order by r.variant_id nulls first, i.name""")
                .param("t", t).query(rs -> {
                    UUID rid = rs.getObject(1, UUID.class);
                    recipes.putIfAbsent(rid, new Object[]{rs.getObject(2, UUID.class), rs.getObject(3, UUID.class)});
                    if (rs.getObject(4) != null)
                        lines.computeIfAbsent(rid, k -> new ArrayList<>()).add(new RecipeLineView(rs.getObject(4, UUID.class), rs.getString(5), rs.getString(6),
                                rs.getBigDecimal(7), money(rs.getBigDecimal(7).multiply(rs.getBigDecimal(8)))));
                });
        Map<UUID, List<RecipeView>> byItem = new HashMap<>();
        recipes.forEach((rid, ref) -> {
            var l = lines.getOrDefault(rid, List.of());
            byItem.computeIfAbsent((UUID) ref[0], k -> new ArrayList<>()).add(new RecipeView(rid, (UUID) ref[1], l,
                    l.stream().map(RecipeLineView::cost).reduce(BigDecimal.ZERO, BigDecimal::add)));
        });
        return db.sql("""
                        select m.id, m.name, c.name, m.price, coalesce(tc.inclusive, dt.inclusive, false), coalesce(tc.rate_pct, dt.rate_pct, 0)
                        from menu_item m join menu_category c on c.id = m.category_id
                        left join tax_configuration tc on tc.id = m.tax_config_id
                        left join tax_configuration dt on dt.tenant_id = m.tenant_id and dt.is_default and dt.active
                        where m.tenant_id = :t and m.active order by c.sort_order, m.sort_order, m.name""")
                .param("t", t)
                .query((rs, n) -> {
                    UUID id = rs.getObject(1, UUID.class);
                    return new DishRecipes(id, rs.getString(2), rs.getString(3), rs.getBigDecimal(4), rs.getBoolean(5), rs.getBigDecimal(6),
                            variants.getOrDefault(id, List.of()), byItem.getOrDefault(id, List.of()));
                }).list();
    }

    public record RecipeReq(@NotNull UUID menuItemId, UUID variantId, @NotNull List<@Valid Line> lines, @Size(max = 400) String notes) {}

    /** Replaces the recipe of a dish (or of one of its sizes). An empty list removes it. */
    @Transactional
    public void saveRecipe(Ctx ctx, RecipeReq r) {
        ctx.require(Perm.INVENTORY_MANAGE);
        Boolean ok = db.sql("""
                        select exists(select 1 from menu_item m where m.id = :m and m.tenant_id = :t)
                           and (cast(:v as uuid) is null or exists(select 1 from menu_variant v where v.id = :v and v.item_id = :m))""")
                .param("m", r.menuItemId()).param("t", ctx.tenantId()).param("v", r.variantId()).query(Boolean.class).single();
        if (!Boolean.TRUE.equals(ok)) throw ApiException.notFound("Dish");
        Set<UUID> seen = new HashSet<>();
        for (Line l : r.lines()) {
            ingredient(ctx, l.ingredientId());
            if (l.quantity().signum() <= 0) throw ApiException.bad("Every ingredient needs a quantity above zero");
            if (!seen.add(l.ingredientId())) throw ApiException.bad("An ingredient is listed twice");
        }
        db.sql("delete from recipe where menu_item_id = :m and " + (r.variantId() == null ? "variant_id is null" : "variant_id = :v"))
                .param("m", r.menuItemId()).param("v", r.variantId()).update();
        if (!r.lines().isEmpty()) {
            UUID id = UUID.randomUUID();
            db.sql("insert into recipe(id, tenant_id, menu_item_id, variant_id, notes) values (:id, :t, :m, :v, :n)")
                    .param("id", id).param("t", ctx.tenantId()).param("m", r.menuItemId()).param("v", r.variantId()).param("n", blank(r.notes())).update();
            for (Line l : r.lines())
                db.sql("insert into recipe_ingredient(id, recipe_id, ingredient_id, quantity) values (:id, :r, :i, :q)")
                        .param("id", UUID.randomUUID()).param("r", id).param("i", l.ingredientId()).param("q", l.quantity()).update();
        }
        audit.log(ctx, r.lines().isEmpty() ? "RECIPE_REMOVED" : "RECIPE_SAVED", "menu_item", r.menuItemId(), r.lines().size() + " ingredients");
    }

    // ------------------------------------------------------------------ dashboard

    public record LowStock(String name, BigDecimal quantity, String unit, BigDecimal minQuantity, BigDecimal daysLeft) {}
    public record Alert(String tone, String title, String detail) {}
    public record Summary(BigDecimal foodCostToday, BigDecimal wastageToday, BigDecimal wastageDailyAverage, long lowStockCount, List<LowStock> lowStock,
                          long awaitingApproval, long openPurchaseOrders, BigDecimal openPurchaseValue, List<Alert> alerts) {}

    /**
     * Inventory figures for the owner overview, with plain alerts. Each alert states the numbers behind it.
     * outletId == null → all outlets of the tenant.
     */
    public Summary summary(UUID tenantId, UUID outletId) {
        Timestamp today = Timestamp.from(LocalDate.now(zone).atStartOfDay(zone).toInstant());
        Timestamp weekAgo = Timestamp.from(LocalDate.now(zone).minusDays(7).atStartOfDay(zone).toInstant());
        String scope = outletId == null ? "tenant_id = :t" : "outlet_id = :o";
        BigDecimal food = money(db.sql("select coalesce(-sum(quantity * unit_cost), 0) from stock_movement where " + scope + " and type = 'CONSUMPTION' and created_at >= :d")
                .param("t", tenantId).param("o", outletId).param("d", today).query(BigDecimal.class).single());
        BigDecimal waste = db.sql("select coalesce(sum(cost), 0) from wastage_record where " + scope + " and created_at >= :d")
                .param("t", tenantId).param("o", outletId).param("d", today).query(BigDecimal.class).single();
        BigDecimal wasteAvg = money(db.sql("select coalesce(sum(cost), 0) / 7 from wastage_record where " + scope + " and created_at >= :w and created_at < :d")
                .param("t", tenantId).param("o", outletId).param("w", weekAgo).param("d", today).query(BigDecimal.class).single());
        var po = db.sql("select count(*) filter (where status = 'PENDING_APPROVAL'), count(*) filter (where status in ('APPROVED','ORDERED','PARTIALLY_RECEIVED')), " +
                        "coalesce(sum(total) filter (where status in ('APPROVED','ORDERED','PARTIALLY_RECEIVED')), 0) from purchase_order where " + scope)
                .param("t", tenantId).param("o", outletId).query((rs, n) -> new Object[]{rs.getLong(1), rs.getLong(2), rs.getBigDecimal(3)}).single();

        List<LowStock> low = new ArrayList<>();
        List<Alert> alerts = new ArrayList<>();
        if (outletId != null) {
            for (StockRow s : stockFor(tenantId, outletId)) {
                if (!s.status().equals("OK") && (s.minQuantity().signum() > 0 || s.avgDailyUse().signum() > 0))
                    low.add(new LowStock(s.name(), s.quantity(), s.unit().name(), s.minQuantity(), s.daysLeft()));
                else if (s.daysLeft() != null && s.daysLeft().compareTo(BigDecimal.ONE) < 0)
                    low.add(new LowStock(s.name(), s.quantity(), s.unit().name(), s.minQuantity(), s.daysLeft()));
                for (Batch b : s.batches())
                    if (!b.expiryDate().isAfter(LocalDate.now(zone).plusDays(2)))
                        alerts.add(new Alert(b.expiryDate().isBefore(LocalDate.now(zone)) ? "red" : "amber",
                                s.name() + (b.expiryDate().isBefore(LocalDate.now(zone)) ? " has expired stock" : " expires soon"),
                                "About " + qty(b.remaining()) + " " + unit(s.unit()) + " from " + b.grnNo() + (b.batchNo() == null ? "" : " (batch " + b.batchNo() + ")")
                                        + ", best before " + b.expiryDate() + "."));
            }
            low.sort(Comparator.comparing((LowStock l) -> l.daysLeft() == null ? BigDecimal.valueOf(999) : l.daysLeft()));
            for (LowStock l : low.subList(0, Math.min(3, low.size())))
                alerts.add(new Alert(l.quantity().signum() <= 0 ? "red" : "amber", l.name() + (l.quantity().signum() <= 0 ? " is out of stock" : " is running low"),
                        qty(l.quantity()) + " " + unit(l.unit()) + " left" + (l.daysLeft() == null ? "" : ", about " + l.daysLeft() + " days at the last 7 days' usage")
                                + (l.minQuantity().signum() > 0 ? "; minimum is " + qty(l.minQuantity()) + " " + unit(l.unit()) : "") + "."));
        }
        if (waste.signum() > 0 && wasteAvg.signum() > 0 && waste.compareTo(wasteAvg.multiply(BigDecimal.valueOf(1.5))) > 0)
            alerts.add(new Alert("amber", "Wastage today is higher than usual", "₹" + waste + " so far today, against a daily average of ₹" + wasteAvg + " over the last 7 days."));
        db.sql("""
                        select i.name, i.unit, p.old_cost, p.new_cost, s.name from ingredient_price_change p join ingredient i on i.id = p.ingredient_id
                        left join supplier s on s.id = p.supplier_id
                        where p.tenant_id = :t and p.created_at >= :w and p.old_cost > 0 and p.new_cost >= p.old_cost * 1.08
                        order by p.new_cost / p.old_cost desc limit 2""")
                .param("t", tenantId).param("w", weekAgo)
                .query(rs -> {
                    BigDecimal pct = rs.getBigDecimal(4).subtract(rs.getBigDecimal(3)).multiply(BigDecimal.valueOf(100)).divide(rs.getBigDecimal(3), 0, RoundingMode.HALF_UP);
                    alerts.add(new Alert("blue", rs.getString(1) + " cost went up " + pct + "%", "₹" + rs.getBigDecimal(3).setScale(2, RoundingMode.HALF_UP) + " → ₹"
                            + rs.getBigDecimal(4).setScale(2, RoundingMode.HALF_UP) + " per " + unit(Ingredient.Unit.valueOf(rs.getString(2)).name())
                            + (rs.getString(5) == null ? "" : " from " + rs.getString(5)) + ". Dishes using it now cost more to make."));
                });
        if ((long) po[0] > 0)
            alerts.add(new Alert("blue", po[0] + " purchase order" + ((long) po[0] == 1 ? "" : "s") + " waiting for approval", "Nothing is sent to a supplier until it is approved."));
        return new Summary(food, waste, wasteAvg, low.size(), low.subList(0, Math.min(6, low.size())), (long) po[0], (long) po[1], (BigDecimal) po[2], alerts);
    }

    static String qty(BigDecimal q) { return q.setScale(2, RoundingMode.HALF_UP).stripTrailingZeros().toPlainString(); }

    static String unit(Object u) {
        return switch (u.toString()) { case "KG" -> "kg"; case "G" -> "g"; case "L" -> "L"; case "ML" -> "ml"; default -> "pcs"; };
    }
}
