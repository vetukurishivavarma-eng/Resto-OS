package com.restaurantos.menu;

import com.restaurantos.auth.Ctx;
import com.restaurantos.common.ApiException;
import com.restaurantos.kitchen.Station;
import com.restaurantos.setup.TaxConfiguration;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

@Service
public class MenuService {
    private final MenuCategory.Repo categories;
    private final MenuItem.Repo items;
    private final MenuVariant.Repo variants;
    private final AddOn.Repo addOns;
    private final TaxConfiguration.Repo taxes;

    public MenuService(MenuCategory.Repo categories, MenuItem.Repo items, MenuVariant.Repo variants, AddOn.Repo addOns, TaxConfiguration.Repo taxes) {
        this.categories = categories;
        this.items = items;
        this.variants = variants;
        this.addOns = addOns;
        this.taxes = taxes;
    }

    public record OptionReq(UUID id, @NotBlank @Size(max = 60) String name, @NotNull @PositiveOrZero BigDecimal price) {}

    public record ItemReq(@NotNull UUID categoryId, @NotBlank @Size(max = 120) String name, @Size(max = 10) String shortCode,
                          @Size(max = 400) String description, @NotNull @PositiveOrZero @Digits(integer = 8, fraction = 2) BigDecimal price,
                          FoodType foodType, Station station, UUID taxConfigId, Boolean available, Integer sortOrder,
                          List<@Valid OptionReq> variants, List<@Valid OptionReq> addOns, @Min(1) @Max(120) Integer prepMinutes,
                          @Min(0) @Max(100000) Integer stockLeft, @Min(0) @Max(1000) Integer lowStockAt) {}

    public record Option(UUID id, String name, BigDecimal price) {}

    public record ItemView(UUID id, UUID categoryId, String name, String shortCode, String description, BigDecimal price,
                           FoodType foodType, Station station, UUID taxConfigId, BigDecimal taxRatePct, boolean taxInclusive,
                           String imageUrl, boolean available, int sortOrder, List<Option> variants, List<Option> addOns, int prepMinutes, Integer stockLeft, int lowStockAt) {}

    public record CategoryView(UUID id, String name, int sortOrder) {}

    public record MenuView(List<CategoryView> categories, List<ItemView> items) {}

    @Transactional(readOnly = true)
    public MenuView menu(UUID tenantId) {
        var cats = categories.findByTenantIdAndActiveTrueOrderBySortOrderAscNameAsc(tenantId);
        var list = items.findByTenantIdAndActiveTrueOrderBySortOrderAscNameAsc(tenantId);
        var ids = list.stream().map(i -> i.id).toList();
        var vByItem = variants.findByItemIdInOrderBySortOrder(ids).stream().collect(Collectors.groupingBy(v -> v.itemId));
        var aByItem = addOns.findByItemIdInOrderBySortOrder(ids).stream().collect(Collectors.groupingBy(a -> a.itemId));
        Map<UUID, TaxConfiguration> taxById = taxes.findByTenantIdOrderByName(tenantId).stream().collect(Collectors.toMap(t -> t.id, Function.identity()));
        var defaultTax = taxById.values().stream().filter(t -> t.isDefault && t.active).findFirst().orElse(null);
        return new MenuView(
                cats.stream().map(c -> new CategoryView(c.id, c.name, c.sortOrder)).toList(),
                list.stream().map(i -> {
                    var tax = i.taxConfigId != null ? taxById.get(i.taxConfigId) : defaultTax;
                    return new ItemView(i.id, i.categoryId, i.name, i.shortCode, i.description, i.price, i.foodType, i.station, i.taxConfigId,
                            tax == null ? BigDecimal.ZERO : tax.ratePct, tax != null && tax.inclusive,
                            i.imagePath == null ? null : "/uploads/" + i.imagePath, i.available, i.sortOrder,
                            vByItem.getOrDefault(i.id, List.of()).stream().map(v -> new Option(v.id, v.name, v.price)).toList(),
                            aByItem.getOrDefault(i.id, List.of()).stream().map(a -> new Option(a.id, a.name, a.price)).toList(), i.prepMinutes, i.stockLeft, i.lowStockAt);
                }).toList());
    }

    @Transactional
    public MenuCategory saveCategory(Ctx ctx, UUID id, String name, Integer sortOrder) {
        var c = id == null ? new MenuCategory() : categories.findByIdAndTenantId(id, ctx.tenantId()).orElseThrow(() -> ApiException.notFound("Category"));
        c.tenantId = ctx.tenantId();
        c.name = name.trim();
        if (sortOrder != null) c.sortOrder = sortOrder;
        c.active = true;
        return categories.save(c);
    }

    @Transactional
    public void archiveCategory(Ctx ctx, UUID id) {
        var c = categories.findByIdAndTenantId(id, ctx.tenantId()).orElseThrow(() -> ApiException.notFound("Category"));
        if (items.countByCategoryIdAndActiveTrue(id) > 0) throw ApiException.conflict("Move or remove the dishes in this category first");
        c.active = false;
        c.name = c.name + " (archived " + c.id.toString().substring(0, 4) + ")"; // frees the name for reuse
    }

    @Transactional
    public MenuItem saveItem(Ctx ctx, UUID id, ItemReq r) {
        categories.findByIdAndTenantId(r.categoryId(), ctx.tenantId()).filter(c -> c.active).orElseThrow(() -> ApiException.bad("Choose a valid category"));
        if (r.taxConfigId() != null) taxes.findByIdAndTenantId(r.taxConfigId(), ctx.tenantId()).orElseThrow(() -> ApiException.bad("Unknown tax"));
        var i = id == null ? new MenuItem() : items.findByIdAndTenantId(id, ctx.tenantId()).orElseThrow(() -> ApiException.notFound("Dish"));
        i.tenantId = ctx.tenantId();
        i.categoryId = r.categoryId();
        i.name = r.name().trim();
        i.shortCode = blankToNull(r.shortCode());
        i.description = blankToNull(r.description());
        i.price = r.price();
        if (r.foodType() != null) i.foodType = r.foodType();
        if (r.station() != null) i.station = r.station();
        i.taxConfigId = r.taxConfigId();
        if (r.available() != null) i.available = r.available();
        if (r.sortOrder() != null) i.sortOrder = r.sortOrder();
        if (r.prepMinutes() != null) i.prepMinutes = r.prepMinutes();
        i.stockLeft = r.stockLeft();  // null clears the count
        if (r.lowStockAt() != null) i.lowStockAt = r.lowStockAt();
        if (i.stockLeft != null && i.stockLeft > 0 && r.available() == null) i.available = true;
        items.save(i);
        syncOptions(i.id, r.variants(), variants.findByItemIdOrderBySortOrder(i.id), MenuVariant::new, v -> v.id,
                (v, o, n) -> { v.itemId = i.id; v.name = o.name().trim(); v.price = o.price(); v.sortOrder = n; }, variants);
        syncOptions(i.id, r.addOns(), addOns.findByItemIdOrderBySortOrder(i.id), AddOn::new, a -> a.id,
                (a, o, n) -> { a.itemId = i.id; a.name = o.name().trim(); a.price = o.price(); a.sortOrder = n; }, addOns);
        return i;
    }

    interface Apply<T> { void apply(T target, OptionReq src, int sortOrder); }

    /** Upsert options by id so ids stay stable for carts already holding them; drop the ones not sent. */
    private <T> void syncOptions(UUID itemId, List<OptionReq> wanted, List<T> existing, java.util.function.Supplier<T> make,
                                 Function<T, UUID> idOf, Apply<T> apply, org.springframework.data.jpa.repository.JpaRepository<T, UUID> repo) {
        if (wanted == null) return;
        Map<UUID, T> byId = existing.stream().collect(Collectors.toMap(idOf, Function.identity()));
        Set<UUID> kept = new HashSet<>();
        for (int n = 0; n < wanted.size(); n++) {
            var o = wanted.get(n);
            T t = o.id() != null && byId.containsKey(o.id()) ? byId.get(o.id()) : make.get();
            apply.apply(t, o, n);
            repo.save(t);
            kept.add(idOf.apply(t));
        }
        repo.flush();
        existing.stream().filter(t -> !kept.contains(idOf.apply(t))).forEach(repo::delete);
    }

    @Transactional
    public void setAvailable(Ctx ctx, UUID id, boolean available) {
        items.findByIdAndTenantId(id, ctx.tenantId()).orElseThrow(() -> ApiException.notFound("Dish")).available = available;
    }

    @Transactional
    public void archiveItem(Ctx ctx, UUID id) {
        items.findByIdAndTenantId(id, ctx.tenantId()).orElseThrow(() -> ApiException.notFound("Dish")).active = false;
    }

    @Transactional
    public void setImage(Ctx ctx, UUID id, String path) {
        items.findByIdAndTenantId(id, ctx.tenantId()).orElseThrow(() -> ApiException.notFound("Dish")).imagePath = path;
    }

    static String blankToNull(String s) { return s == null || s.isBlank() ? null : s.trim(); }
}
