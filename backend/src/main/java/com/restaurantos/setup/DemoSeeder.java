package com.restaurantos.setup;

import com.restaurantos.auth.*;
import com.restaurantos.billing.BillingService;
import com.restaurantos.billing.Payment;
import com.restaurantos.kitchen.KitchenService;
import com.restaurantos.kitchen.Station;
import com.restaurantos.menu.*;
import com.restaurantos.orders.OrderService;
import com.restaurantos.orders.OrderType;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalTime;
import java.util.*;

import static com.restaurantos.kitchen.Station.*;
import static com.restaurantos.menu.FoodType.*;

/**
 * Creates "Spice Route Kitchen" (demo tenant) on first start when app.demo-seed=true.
 * Past orders are created through the real order/billing services and then back-dated,
 * so every dashboard number is a real aggregate of real rows.
 */
@Component
public class DemoSeeder implements ApplicationRunner {
    public static final String PASSWORD = "demo1234";
    private static final Logger log = LoggerFactory.getLogger(DemoSeeder.class);

    private final boolean enabled;
    private final AppUser.Repo users;
    private final Tenant.Repo tenants;
    private final Restaurant.Repo restaurants;
    private final Outlet.Repo outlets;
    private final TaxConfiguration.Repo taxes;
    private final MenuCategory.Repo categories;
    private final MenuItem.Repo items;
    private final MenuVariant.Repo variants;
    private final AddOn.Repo addOns;
    private final SeatingArea.Repo areas;
    private final DiningTable.Repo tables;
    private final OrderService orders;
    private final BillingService billing;
    private final KitchenService kitchen;
    private final PasswordEncoder encoder;
    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;

    public DemoSeeder(@Value("${app.demo-seed}") boolean enabled, AppUser.Repo users, Tenant.Repo tenants, Restaurant.Repo restaurants,
                      Outlet.Repo outlets, TaxConfiguration.Repo taxes, MenuCategory.Repo categories, MenuItem.Repo items,
                      MenuVariant.Repo variants, AddOn.Repo addOns, SeatingArea.Repo areas, DiningTable.Repo tables,
                      OrderService orders, BillingService billing, KitchenService kitchen, PasswordEncoder encoder,
                      JdbcTemplate jdbc, TransactionTemplate tx) {
        this.enabled = enabled;
        this.users = users;
        this.tenants = tenants;
        this.restaurants = restaurants;
        this.outlets = outlets;
        this.taxes = taxes;
        this.categories = categories;
        this.items = items;
        this.variants = variants;
        this.addOns = addOns;
        this.areas = areas;
        this.tables = tables;
        this.orders = orders;
        this.billing = billing;
        this.kitchen = kitchen;
        this.encoder = encoder;
        this.jdbc = jdbc;
        this.tx = tx;
    }

    @Override
    public void run(ApplicationArguments args) {
        if (!enabled) return;
        if (!users.existsByUsernameIgnoreCase("demo.owner")) {
            tx.executeWithoutResult(s -> seed());
            log.info("Demo restaurant created. Log in as demo.owner / demo.cashier / demo.waiter / demo.kitchen / demo.manager, password {}", PASSWORD);
        }
        // Also runs once on demos seeded before these features existed.
        UUID demo = users.findByUsernameIgnoreCase("demo.owner").map(u -> u.tenantId).orElseThrow();
        if (!users.existsByUsernameIgnoreCase("demo.waiter2")) tx.executeWithoutResult(s -> growthExtras(demo));
    }

    /** Data for the guest-facing features: regulars, feedback, waiter sections, call history, bookings, portions, online ordering. */
    private void growthExtras(UUID tenant) {
        UUID w1 = users.findByUsernameIgnoreCase("demo.waiter").orElseThrow().id;
        UUID main = jdbc.queryForObject("select outlet_id from user_outlet where user_id = ? limit 1", UUID.class, w1); // Banjara Hills
        Tenant t = tenants.findById(tenant).orElseThrow();
        AppUser w2 = user(t, "Demo Waiter 2", "demo.waiter2", Role.WAITER, null, outlets.findById(main).orElseThrow());

        jdbc.update("update outlet set online_ordering = true, upi_id = 'spiceroute@demo' where tenant_id = ?", tenant);
        jdbc.update("update menu_item set prep_minutes = case station when 'BEVERAGE' then 5 when 'DESSERT' then 8 when 'GRILL' then 18 else 14 end where tenant_id = ?", tenant);
        jdbc.update("update menu_item set stock_left = 4, low_stock_at = 5 where id = (select id from menu_item where tenant_id = ? and station = 'KITCHEN' order by sort_order, name offset 2 limit 1)", tenant);
        jdbc.update("update menu_item set stock_left = 11, low_stock_at = 5 where id = (select id from menu_item where tenant_id = ? and station = 'GRILL' order by sort_order, name limit 1)", tenant);
        // sections: indoor tables to waiter 1, terrace to waiter 2
        jdbc.update("update dining_table set waiter_id = ? where outlet_id = ? and label like 'T%'", w1, main);
        jdbc.update("update dining_table set waiter_id = ? where outlet_id = ? and label like 'R%'", w2.id, main);

        Random rnd = new Random(7);
        // Regulars: a pool of phones spread over past paid dine-in/takeaway bills.
        var past = jdbc.queryForList("select id, total, completed_at from orders where tenant_id = ? and status = 'COMPLETED' and channel = 'DIRECT' and completed_at < now() - interval '12 hours' order by completed_at", tenant);
        for (var row : past) {
            if (rnd.nextInt(10) >= 6) continue;
            int n = 1 + (int) Math.floor(Math.pow(rnd.nextDouble(), 2) * 24); // a few very regular guests, a long tail
            String phone = "90000000" + String.format("%02d", n);
            UUID order = (UUID) row.get("id");
            jdbc.update("update orders set customer_phone = ?, customer_name = ? where id = ?", phone, "Regular " + String.format("%02d", n), order);
            jdbc.update("""
                    insert into customer(id, tenant_id, phone, name, visits, total_spent, points, first_visit, last_visit)
                    values (gen_random_uuid(), ?, ?, ?, 1, ?, floor(?::numeric / 100), ?, ?)
                    on conflict (tenant_id, phone) do update set visits = customer.visits + 1, total_spent = customer.total_spent + excluded.total_spent,
                      points = customer.points + excluded.points, last_visit = greatest(customer.last_visit, excluded.last_visit)""",
                    tenant, phone, "Regular " + String.format("%02d", n), row.get("total"), row.get("total"), row.get("completed_at"), row.get("completed_at"));
            jdbc.update("insert into customer_visit(order_id, customer_id) select ?, id from customer where tenant_id = ? and phone = ?", order, tenant, phone);
        }
        jdbc.update("update customer set birthday = (current_date + 3) - interval '31 years' where tenant_id = ? and phone = '9000000001'", tenant);
        jdbc.update("update customer set birthday = (current_date + 5) - interval '27 years' where tenant_id = ? and phone = '9000000004'", tenant);

        // Feedback on about a third of past dine-in bills; mostly happy, a few that need the owner's attention.
        String[] good = {"Biryani was spot on", "Quick service", null, null, "Loved the kebabs", null};
        String[] bad = {"Waited too long for the bill", "Starter came cold", "Table was not cleaned on time"};
        for (var row : jdbc.queryForList("select id, outlet_id, completed_at from orders where tenant_id = ? and status = 'COMPLETED' and order_type = 'DINE_IN'", tenant)) {
            if (rnd.nextInt(3) != 0) continue;
            int rating = rnd.nextInt(10) < 8 ? 4 + rnd.nextInt(2) : 2 + rnd.nextInt(2);
            String comment = rating >= 4 ? good[rnd.nextInt(good.length)] : bad[rnd.nextInt(bad.length)];
            jdbc.update("insert into feedback(id, tenant_id, outlet_id, order_id, rating, comment, created_at) values (gen_random_uuid(), ?, ?, ?, ?, ?, ?::timestamptz + interval '3 minutes')",
                    tenant, row.get("outlet_id"), row.get("id"), rating, comment, row.get("completed_at"));
        }

        // Waiter calls answered over the past week, for the response leaderboard.
        for (var row : jdbc.queryForList("select o.id, o.outlet_id, o.table_id, o.created_at, t.waiter_id from orders o join dining_table t on t.id = o.table_id where o.tenant_id = ? and o.status = 'COMPLETED' and o.created_at < now() - interval '12 hours'", tenant)) {
            UUID by = row.get("waiter_id") != null ? (UUID) row.get("waiter_id") : w1;
            int secs = by.equals(w1) ? 25 + rnd.nextInt(110) : 40 + rnd.nextInt(170);
            jdbc.update("""
                    insert into table_call(id, tenant_id, outlet_id, table_id, reason, created_at, arrived_at, arrived_by, response_seconds)
                    values (gen_random_uuid(), ?, ?, ?, 'ORDER', ?::timestamptz - interval '2 minutes', ?::timestamptz - interval '2 minutes' + make_interval(secs => ?), ?, ?)""",
                    tenant, row.get("outlet_id"), row.get("table_id"), row.get("created_at"), row.get("created_at"), secs, by, secs);
        }

        // Tonight's bookings and the waitlist.
        String day = "((now() at time zone 'Asia/Kolkata')::date";
        jdbc.update("insert into reservation(id, tenant_id, outlet_id, kind, name, phone, party_size, at, notes) values " +
                "(gen_random_uuid(), ?, ?, 'BOOKING', 'Booking: birthday', '9000000101', 6, " + day + " + time '20:00') at time zone 'Asia/Kolkata', 'Cake at 9'), " +
                "(gen_random_uuid(), ?, ?, 'BOOKING', 'Booking: office team', '9000000102', 4, " + day + " + time '21:00') at time zone 'Asia/Kolkata', null), " +
                "(gen_random_uuid(), ?, ?, 'WAITLIST', 'Walk-in couple', '9000000103', 2, null, null)",
                tenant, main, tenant, main, tenant, main);
    }

    record Dish(UUID id, BigDecimal price, List<UUID> variants, List<UUID> addOns) {}

    private void seed() {
        var t = new Tenant();
        t.name = "Spice Route Kitchen";
        tenants.save(t);
        var r = new Restaurant();
        r.tenantId = t.id;
        r.name = "Spice Route Kitchen";
        r.legalName = "Spice Route Hospitality (Demo)";
        r.gstin = "36AABCS1234F1Z5";
        r.fssaiNo = "13624000000000";
        r.phone = "040 0000 0000";
        r.onboardingComplete = true;
        restaurants.save(r);

        Outlet main = outlet(t, r, "Banjara Hills", "Road No. 12, Banjara Hills", "SRB", BigDecimal.ZERO);
        Outlet second = outlet(t, r, "Kondapur", "Botanical Garden Road, Kondapur", "SRK", BigDecimal.ZERO);

        var gst = new TaxConfiguration();
        gst.tenantId = t.id;
        gst.name = "GST 5%";
        gst.ratePct = new BigDecimal("5");
        gst.splitCgstSgst = true;
        gst.isDefault = true;
        taxes.save(gst);

        AppUser owner = user(t, "Demo Owner", "demo.owner", Role.OWNER, null);
        user(t, "Demo Manager", "demo.manager", Role.MANAGER, null, main, second);
        AppUser cashier = user(t, "Demo Cashier", "demo.cashier", Role.CASHIER, null, main);
        user(t, "Demo Waiter", "demo.waiter", Role.WAITER, null, main);
        user(t, "Demo Chef", "demo.kitchen", Role.KITCHEN, null, main);
        user(t, "Demo Cashier (Kondapur)", "demo.cashier2", Role.CASHIER, null, second);
        cashier.setExtras(EnumSet.of(Perm.DISCOUNT_APPLY));

        List<Dish> menu = menu(t.id);
        List<UUID> mainTables = tablesFor(t, main, new String[]{"Indoor", "Terrace"}, 12);
        List<UUID> secondTables = tablesFor(t, second, new String[]{"Main hall"}, 8);

        Random rnd = new Random(42);
        Ctx ownerAtMain = new Ctx(owner.id, t.id, owner.name, Role.OWNER, EnumSet.allOf(Perm.class), null, main.id);
        Ctx ownerAtSecond = new Ctx(owner.id, t.id, owner.name, Role.OWNER, EnumSet.allOf(Perm.class), null, second.id);
        Instant now = Instant.now();
        for (int day = 6; day >= 1; day--) {
            history(ownerAtMain, menu, mainTables, rnd, 10 + rnd.nextInt(9), now.minus(Duration.ofDays(day)));
            history(ownerAtSecond, menu, secondTables, rnd, 5 + rnd.nextInt(6), now.minus(Duration.ofDays(day)));
        }
        // Today: a few settled bills (timestamped now) plus live tables for the floor and kitchen screens.
        for (int i = 0; i < 4; i++) { // cooked, handed over, then paid, so nothing is left on the kitchen screen
            var id = place(ownerAtMain, menu, null, rnd, OrderType.TAKEAWAY);
            orders.detail(ownerAtMain, id).tickets().forEach(k -> kitchen.act(ownerAtMain, k.id(), KitchenService.Action.READY));
            kitchen.serveOrder(ownerAtMain, id);
            settle(ownerAtMain, id, rnd);
        }
        var t2 = place(ownerAtMain, menu, mainTables.get(1), rnd, OrderType.DINE_IN);
        var t5 = place(ownerAtMain, menu, mainTables.get(4), rnd, OrderType.DINE_IN);
        orders.detail(ownerAtMain, t5).tickets().forEach(k -> kitchen.act(ownerAtMain, k.id(), KitchenService.Action.START));
        var t7 = place(ownerAtMain, menu, mainTables.get(6), rnd, OrderType.DINE_IN);
        orders.detail(ownerAtMain, t7).tickets().forEach(k -> kitchen.act(ownerAtMain, k.id(), KitchenService.Action.READY));
        jdbc.update("update kitchen_ticket set created_at = now() - interval '18 minutes' where order_id = ?", t2); // one "delayed" ticket
    }

    private Outlet outlet(Tenant t, Restaurant r, String name, String address, String prefix, BigDecimal serviceCharge) {
        var o = new Outlet();
        o.tenantId = t.id;
        o.restaurantId = r.id;
        o.name = name;
        o.address = address;
        o.city = "Hyderabad";
        o.stateCode = "36";
        o.phone = "040 0000 0000";
        o.opensAt = LocalTime.of(11, 0);
        o.closesAt = LocalTime.of(23, 0);
        o.serviceChargePct = serviceCharge;
        o.swiggyCommissionPct = new java.math.BigDecimal("22");
        o.zomatoCommissionPct = new java.math.BigDecimal("24");
        o.invoicePrefix = prefix;
        o.receiptHeader = "Authentic Hyderabadi cuisine";
        return outlets.save(o);
    }

    private AppUser user(Tenant t, String name, String username, Role role, Station station, Outlet... outletList) {
        var u = new AppUser();
        u.tenantId = t.id;
        u.name = name;
        u.username = username;
        u.passwordHash = encoder.encode(PASSWORD);
        u.role = role;
        u.kitchenStation = station == null ? null : station.name();
        users.save(u);
        users.flush();
        for (Outlet o : outletList) users.addOutlet(u.id, o.id);
        return u;
    }

    private List<UUID> tablesFor(Tenant t, Outlet o, String[] areaNames, int count) {
        List<UUID> ids = new ArrayList<>();
        for (int a = 0; a < areaNames.length; a++) {
            var area = new SeatingArea();
            area.tenantId = t.id;
            area.outletId = o.id;
            area.name = areaNames[a];
            area.sortOrder = a;
            areas.save(area);
            int per = count / areaNames.length;
            for (int n = 1; n <= per; n++) {
                var d = new DiningTable();
                d.tenantId = t.id;
                d.outletId = o.id;
                d.areaId = area.id;
                d.label = (a == 0 ? "T" : "R") + n;
                d.seats = n % 3 == 0 ? 6 : n % 2 == 0 ? 4 : 2;
                d.sortOrder = a * 100 + n;
                ids.add(tables.save(d).id);
            }
        }
        return ids;
    }

    private List<Dish> menu(UUID tenantId) {
        List<Dish> all = new ArrayList<>();
        String[][] data = {
                // category, name, price, type, station, variants "Half:220|Full:380", add-ons, description
                {"Starters", "Paneer Tikka", "280", "VEG", "GRILL", "", "", "Cottage cheese, tandoor-charred with peppers"},
                {"Starters", "Chicken 65", "300", "NON_VEG", "KITCHEN", "", "", "Spicy deep-fried chicken, curry leaves"},
                {"Starters", "Veg Manchurian", "220", "VEG", "KITCHEN", "", "", ""},
                {"Starters", "Tandoori Chicken", "320", "NON_VEG", "GRILL", "Half:320|Full:580", "", "Marinated overnight, clay-oven roasted"},
                {"Starters", "Chilli Paneer", "260", "VEG", "KITCHEN", "", "", ""},
                {"Biryani", "Chicken Dum Biryani", "220", "NON_VEG", "KITCHEN", "Half:220|Full:380", "Extra raita:30|Boiled egg:20", "Hyderabadi kacchi dum, slow-cooked"},
                {"Biryani", "Mutton Biryani", "320", "NON_VEG", "KITCHEN", "Half:320|Full:560", "Extra raita:30", ""},
                {"Biryani", "Veg Biryani", "180", "VEG", "KITCHEN", "Half:180|Full:300", "Extra raita:30", ""},
                {"Biryani", "Egg Biryani", "240", "EGG", "KITCHEN", "", "Extra raita:30", ""},
                {"Main Course", "Paneer Butter Masala", "290", "VEG", "KITCHEN", "", "", "Tomato-butter gravy, cream"},
                {"Main Course", "Butter Chicken", "340", "NON_VEG", "KITCHEN", "", "", ""},
                {"Main Course", "Dal Tadka", "200", "VEG", "KITCHEN", "", "", ""},
                {"Main Course", "Kadai Veg", "240", "VEG", "KITCHEN", "", "", ""},
                {"Main Course", "Chicken Curry", "300", "NON_VEG", "KITCHEN", "", "", "Andhra-style, medium spicy"},
                {"Breads", "Butter Naan", "60", "VEG", "GRILL", "", "", ""},
                {"Breads", "Tandoori Roti", "30", "VEG", "GRILL", "", "", ""},
                {"Breads", "Garlic Naan", "70", "VEG", "GRILL", "", "", ""},
                {"Breads", "Rumali Roti", "40", "VEG", "GRILL", "", "", ""},
                {"Beverages", "Masala Chai", "40", "VEG", "BEVERAGE", "", "", ""},
                {"Beverages", "Sweet Lassi", "90", "VEG", "BEVERAGE", "", "", ""},
                {"Beverages", "Fresh Lime Soda", "80", "VEG", "BEVERAGE", "Sweet:80|Salted:80", "", ""},
                {"Beverages", "Cold Coffee", "120", "VEG", "BEVERAGE", "", "Ice cream scoop:40", ""},
                {"Beverages", "Mineral Water", "30", "VEG", "BEVERAGE", "", "", ""},
                {"Desserts", "Gulab Jamun", "90", "VEG", "DESSERT", "", "", "Two pieces, served warm"},
                {"Desserts", "Double Ka Meetha", "120", "VEG", "DESSERT", "", "", "Hyderabadi bread pudding"},
                {"Desserts", "Qubani Ka Meetha", "140", "VEG", "DESSERT", "", "Ice cream scoop:40", "Apricot dessert"},
                {"Desserts", "Ice Cream", "100", "VEG", "DESSERT", "Vanilla:100|Chocolate:110|Butterscotch:110", "", ""},
        };
        Map<String, MenuCategory> cats = new LinkedHashMap<>();
        int sort = 0;
        for (String[] d : data) {
            MenuCategory c = cats.computeIfAbsent(d[0], n -> {
                var x = new MenuCategory();
                x.tenantId = tenantId;
                x.name = n;
                x.sortOrder = cats.size();
                return categories.save(x);
            });
            var m = new MenuItem();
            m.tenantId = tenantId;
            m.categoryId = c.id;
            m.name = d[1];
            m.price = new BigDecimal(d[2]);
            m.foodType = FoodType.valueOf(d[3]);
            m.station = Station.valueOf(d[4]);
            m.description = d[7].isEmpty() ? null : d[7];
            m.sortOrder = sort++;
            items.save(m);
            List<UUID> vs = new ArrayList<>(), as = new ArrayList<>();
            int n = 0;
            for (String v : d[5].isEmpty() ? new String[0] : d[5].split("\\|")) {
                var x = new MenuVariant();
                x.itemId = m.id;
                x.name = v.split(":")[0];
                x.price = new BigDecimal(v.split(":")[1]);
                x.sortOrder = n++;
                vs.add(variants.save(x).id);
            }
            n = 0;
            for (String a : d[6].isEmpty() ? new String[0] : d[6].split("\\|")) {
                var x = new AddOn();
                x.itemId = m.id;
                x.name = a.split(":")[0];
                x.price = new BigDecimal(a.split(":")[1]);
                x.sortOrder = n++;
                as.add(addOns.save(x).id);
            }
            all.add(new Dish(m.id, m.price, vs, as));
        }
        return all;
    }

    private UUID place(Ctx ctx, List<Dish> menu, UUID tableId, Random rnd, OrderType type) { return place(ctx, menu, tableId, rnd, type, null); }

    private UUID place(Ctx ctx, List<Dish> menu, UUID tableId, Random rnd, OrderType type, com.restaurantos.orders.Channel channel) {
        int lines = 1 + rnd.nextInt(4);
        List<OrderService.LineReq> reqs = new ArrayList<>();
        for (int i = 0; i < lines; i++) {
            Dish d = menu.get(rnd.nextInt(menu.size()));
            UUID v = d.variants().isEmpty() ? null : d.variants().get(rnd.nextInt(d.variants().size()));
            List<UUID> a = !d.addOns().isEmpty() && rnd.nextInt(4) == 0 ? List.of(d.addOns().getFirst()) : List.of();
            reqs.add(new OrderService.LineReq(d.id(), v, a, 1 + rnd.nextInt(2), null));
        }
        return orders.create(ctx, new OrderService.CreateReq(type, tableId, null, null, null, tableId == null ? null : 2 + rnd.nextInt(3),
                null, reqs, true, false, null, channel,
                channel == null ? null : (channel == com.restaurantos.orders.Channel.SWIGGY ? "SW" : "ZO") + (100000 + rnd.nextInt(900000)))).id();
    }

    private void settle(Ctx ctx, UUID orderId, Random rnd) {
        var o = orders.detail(ctx, orderId);
        var method = o.channel() != com.restaurantos.orders.Channel.DIRECT ? Payment.Method.PLATFORM
                : new Payment.Method[]{Payment.Method.UPI, Payment.Method.UPI, Payment.Method.CASH, Payment.Method.CARD}[rnd.nextInt(4)];
        billing.settle(ctx, orderId, new BillingService.SettleReq(List.of(new BillingService.PayReq(method, o.total(), null, null)), null));
    }

    private void history(Ctx ctx, List<Dish> menu, List<UUID> tableIds, Random rnd, int count, Instant dayRef) {
        for (int i = 0; i < count; i++) {
            int kind = rnd.nextInt(8); // ~half dine-in, then takeaway, Swiggy, Zomato
            boolean dineIn = kind < 4;
            var channel = kind == 5 || kind == 6 ? com.restaurantos.orders.Channel.SWIGGY : kind == 7 ? com.restaurantos.orders.Channel.ZOMATO : null;
            UUID id = place(ctx, menu, dineIn ? tableIds.get(rnd.nextInt(tableIds.size())) : null, rnd,
                    dineIn ? OrderType.DINE_IN : channel != null ? OrderType.DELIVERY : OrderType.TAKEAWAY, channel);
            settle(ctx, id, rnd);
            // back-date into the lunch / dinner rush of that day
            Instant at = dayRef.truncatedTo(java.time.temporal.ChronoUnit.DAYS).plus(Duration.ofMinutes((rnd.nextBoolean() ? 7 * 60 : 14 * 60) + rnd.nextInt(180)));
            Timestamp c = Timestamp.from(at), done = Timestamp.from(at.plus(Duration.ofMinutes(35 + rnd.nextInt(30))));
            jdbc.update("update orders set created_at = ?, updated_at = ?, completed_at = ? where id = ?", c, done, done, id);
            jdbc.update("update payment set created_at = ? where order_id = ?", done, id);
            jdbc.update("update invoice set issued_at = ?, created_at = ? where order_id = ?", done, done, id);
            jdbc.update("update order_status_history set changed_at = ? where order_id = ?", done, id);
            jdbc.update("update kitchen_ticket set status = 'SERVED', created_at = ?, accepted_at = ?, started_at = ?, ready_at = ?, updated_at = ? where order_id = ?", c, c, c, done, done, id);
        }
    }
}
