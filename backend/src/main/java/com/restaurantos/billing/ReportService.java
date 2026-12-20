package com.restaurantos.billing;

import com.restaurantos.auth.Ctx;
import com.restaurantos.auth.Perm;
import com.restaurantos.setup.Outlet;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.*;

/** Read-only aggregates straight from SQL. Every number here comes from recorded orders and payments. */
@Service
public class ReportService {
    private final NamedParameterJdbcTemplate db;
    private final Outlet.Repo outlets;
    private final ZoneId zone;

    public ReportService(NamedParameterJdbcTemplate db, Outlet.Repo outlets, @Value("${app.timezone}") String zone) {
        this.db = db;
        this.outlets = outlets;
        this.zone = ZoneId.of(zone);
    }

    public record MethodTotal(String method, long count, BigDecimal amount) {}
    public record ItemTotal(String name, long quantity, BigDecimal revenue) {}
    public record DayPoint(LocalDate day, long orders, BigDecimal sales) {}
    /** Sales by where the order came from. commission = platform's cut at the % saved on each order; net = sales - commission. */
    public record ChannelTotal(String channel, long orders, BigDecimal sales, BigDecimal commission, BigDecimal net) {}
    /** Kitchen speed per dish: average minutes from KOT to ready, against the dish's prep time. */
    public record DishSpeed(String name, long tickets, double avgMinutes, int targetMinutes, long late) {}
    public record HourSpeed(int hour, long tickets, double avgMinutes, long late) {}
    public record KitchenSpeed(List<DishSpeed> dishes, List<HourSpeed> hours) {}
    public record OutletTotal(UUID outletId, String name, long orders, BigDecimal sales) {}

    public record DayClose(LocalDate date, String outletName, long completedOrders, long cancelledOrders, BigDecimal cancelledValue,
                           BigDecimal grossSales, BigDecimal discounts, BigDecimal serviceCharge, BigDecimal cgst, BigDecimal sgst,
                           BigDecimal otherTax, BigDecimal roundOff, BigDecimal netSales, BigDecimal averageOrderValue,
                           List<MethodTotal> payments, List<MethodTotal> refunds, BigDecimal collected, BigDecimal refunded,
                           BigDecimal netCollection, long openOrders, BigDecimal openOrdersValue, List<ItemTotal> topItems, List<ChannelTotal> channels) {}

    public record Overview(BigDecimal todaySales, long todayOrders, BigDecimal averageOrderValue, BigDecimal yesterdaySales,
                           long runningOrders, BigDecimal discountsToday, List<DayPoint> trend, List<ItemTotal> topItems,
                           List<MethodTotal> paymentMix, List<OutletTotal> outlets, List<ChannelTotal> channels) {}

    private MapSqlParameterSource day(UUID outlet, LocalDate d) {
        return new MapSqlParameterSource("outlet", outlet)
                .addValue("from", Timestamp.from(d.atStartOfDay(zone).toInstant()))
                .addValue("to", Timestamp.from(d.plusDays(1).atStartOfDay(zone).toInstant()));
    }

    public DayClose dayClose(Ctx ctx, LocalDate date) {
        if (!ctx.can(Perm.REPORTS_VIEW)) ctx.require(Perm.BILL_SETTLE); // cashiers close their own day
        UUID outlet = ctx.outlet();
        var p = day(outlet, date);
        var s = db.queryForMap("""
                select count(*) as n, coalesce(sum(o.subtotal),0) gross, coalesce(sum(o.discount_amount),0) disc,
                       coalesce(sum(o.service_charge),0) sc, coalesce(sum(i.cgst),0) cgst, coalesce(sum(i.sgst),0) sgst,
                       coalesce(sum(i.other_tax),0) other, coalesce(sum(o.round_off),0) ro, coalesce(sum(o.total),0) net
                from orders o left join invoice i on i.order_id = o.id
                where o.outlet_id = :outlet and o.status = 'COMPLETED' and o.completed_at >= :from and o.completed_at < :to""", p);
        var c = db.queryForMap("""
                select count(*) n, coalesce(sum(total),0) v from orders
                where outlet_id = :outlet and status = 'CANCELLED' and updated_at >= :from and updated_at < :to""", p);
        var open = db.queryForMap("select count(*) n, coalesce(sum(total),0) v from orders where outlet_id = :outlet and status not in ('COMPLETED','CANCELLED')", p);
        var pays = methods("select method, count(*) n, sum(amount) amt from payment where outlet_id = :outlet and created_at >= :from and created_at < :to group by method order by method", p);
        var refs = methods("select method, count(*) n, sum(amount) amt from refund where outlet_id = :outlet and created_at >= :from and created_at < :to group by method order by method", p);
        BigDecimal collected = pays.stream().map(MethodTotal::amount).reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal refunded = refs.stream().map(MethodTotal::amount).reduce(BigDecimal.ZERO, BigDecimal::add);
        long n = ((Number) s.get("n")).longValue();
        BigDecimal net = (BigDecimal) s.get("net");
        return new DayClose(date, outlets.findById(outlet).map(o -> o.name).orElse(""), n, ((Number) c.get("n")).longValue(), (BigDecimal) c.get("v"),
                (BigDecimal) s.get("gross"), (BigDecimal) s.get("disc"), (BigDecimal) s.get("sc"), (BigDecimal) s.get("cgst"), (BigDecimal) s.get("sgst"),
                (BigDecimal) s.get("other"), (BigDecimal) s.get("ro"), net, n == 0 ? BigDecimal.ZERO : net.divide(BigDecimal.valueOf(n), 2, java.math.RoundingMode.HALF_UP),
                pays, refs, collected, refunded, collected.subtract(refunded),
                ((Number) open.get("n")).longValue(), (BigDecimal) open.get("v"), topItems("o.outlet_id = :outlet", p, 10),
                channels("o.outlet_id = :outlet", p));
    }

    /** Owner overview. allOutlets=true aggregates every outlet of the tenant. */
    public Overview overview(Ctx ctx, boolean allOutlets) {
        ctx.require(Perm.REPORTS_VIEW);
        LocalDate today = LocalDate.now(zone);
        var p = day(allOutlets ? null : ctx.outlet(), today).addValue("tenant", ctx.tenantId());
        String scope = allOutlets ? "o.tenant_id = :tenant" : "o.outlet_id = :outlet";
        var t = db.queryForMap("select count(*) n, coalesce(sum(o.total),0) v, coalesce(sum(o.discount_amount),0) d from orders o where " + scope +
                " and o.status = 'COMPLETED' and o.completed_at >= :from and o.completed_at < :to", p);
        var yp = day(allOutlets ? null : ctx.outlet(), today.minusDays(1)).addValue("tenant", ctx.tenantId());
        BigDecimal yesterday = db.queryForObject("select coalesce(sum(o.total),0) from orders o where " + scope +
                " and o.status = 'COMPLETED' and o.completed_at >= :from and o.completed_at < :to", yp, BigDecimal.class);
        Long running = db.queryForObject("select count(*) from orders o where " + scope + " and o.status not in ('COMPLETED','CANCELLED')", p, Long.class);

        var tp = new MapSqlParameterSource(p.getValues()).addValue("from", Timestamp.from(today.minusDays(6).atStartOfDay(zone).toInstant())).addValue("tz", zone.getId());
        Map<LocalDate, DayPoint> byDay = new HashMap<>();
        db.query("select (o.completed_at at time zone :tz)::date d, count(*) n, sum(o.total) v from orders o where " + scope +
                " and o.status = 'COMPLETED' and o.completed_at >= :from group by 1", tp,
                rs -> { byDay.put(rs.getDate("d").toLocalDate(), new DayPoint(rs.getDate("d").toLocalDate(), rs.getLong("n"), rs.getBigDecimal("v"))); });
        List<DayPoint> trend = new ArrayList<>();
        for (int i = 6; i >= 0; i--) {
            LocalDate d = today.minusDays(i);
            trend.add(byDay.getOrDefault(d, new DayPoint(d, 0, BigDecimal.ZERO)));
        }
        var mix = methods("select method, count(*) n, sum(amount) amt from payment o where " + scope + " and created_at >= :from and created_at < :to group by method order by method", p);
        List<OutletTotal> perOutlet = db.query("""
                select ot.id, ot.name, count(o.id) n, coalesce(sum(o.total),0) v from outlet ot
                left join orders o on o.outlet_id = ot.id and o.status = 'COMPLETED' and o.completed_at >= :from and o.completed_at < :to
                where ot.tenant_id = :tenant and ot.active group by ot.id, ot.name order by v desc""", p,
                (rs, i) -> new OutletTotal(rs.getObject("id", UUID.class), rs.getString("name"), rs.getLong("n"), rs.getBigDecimal("v")));
        long n = ((Number) t.get("n")).longValue();
        BigDecimal v = (BigDecimal) t.get("v");
        return new Overview(v, n, n == 0 ? BigDecimal.ZERO : v.divide(BigDecimal.valueOf(n), 2, java.math.RoundingMode.HALF_UP), yesterday,
                running == null ? 0 : running, (BigDecimal) t.get("d"), trend, topItems(scope, p, 5), mix, perOutlet, channels(scope, p));
    }

    private List<MethodTotal> methods(String sql, MapSqlParameterSource p) {
        return db.query(sql, p, (rs, i) -> new MethodTotal(rs.getString("method"), rs.getLong("n"), rs.getBigDecimal("amt")));
    }

    public KitchenSpeed kitchen(Ctx ctx, int days) {
        ctx.require(Perm.REPORTS_VIEW);
        var p = new MapSqlParameterSource("outlet", ctx.outlet()).addValue("tz", zone.getId())
                .addValue("from", Timestamp.from(LocalDate.now(zone).minusDays(Math.max(1, Math.min(days, 90)) - 1L).atStartOfDay(zone).toInstant()));
        String base = """
                from kitchen_ticket k join kitchen_ticket_item ki on ki.ticket_id = k.id
                join order_item oi on oi.id = ki.order_item_id left join menu_item m on m.id = oi.menu_item_id
                where k.outlet_id = :outlet and k.created_at >= :from and k.ready_at is not null and not ki.cancelled""";
        var dishes = db.query("select oi.item_name, count(distinct k.id) n, avg(extract(epoch from k.ready_at - k.created_at) / 60) av, " +
                        "max(coalesce(m.prep_minutes, 15)) tgt, count(distinct k.id) filter (where k.ready_at - k.created_at > make_interval(mins => coalesce(m.prep_minutes, 15))) late " +
                        base + " group by oi.item_name order by av desc limit 30", p,
                (rs, i) -> new DishSpeed(rs.getString(1), rs.getLong(2), round1(rs.getDouble(3)), rs.getInt(4), rs.getLong(5)));
        var hours = db.query("select extract(hour from k.created_at at time zone :tz)::int h, count(*) n, avg(extract(epoch from k.ready_at - k.created_at) / 60) av, " +
                        "count(*) filter (where k.ready_at - k.created_at > make_interval(mins => k.target_minutes)) late " +
                        "from kitchen_ticket k where k.outlet_id = :outlet and k.created_at >= :from and k.ready_at is not null group by 1 order by 1", p,
                (rs, i) -> new HourSpeed(rs.getInt(1), rs.getLong(2), round1(rs.getDouble(3)), rs.getLong(4)));
        return new KitchenSpeed(dishes, hours);
    }

    private static double round1(double v) { return Math.round(v * 10) / 10.0; }

    private List<ChannelTotal> channels(String scope, MapSqlParameterSource p) {
        return db.query("select o.channel, count(*) n, sum(o.total) v, round(sum(o.total * o.commission_pct / 100), 2) c from orders o where " + scope +
                        " and o.status = 'COMPLETED' and o.completed_at >= :from and o.completed_at < :to group by o.channel order by v desc",
                p, (rs, i) -> new ChannelTotal(rs.getString("channel"), rs.getLong("n"), rs.getBigDecimal("v"), rs.getBigDecimal("c"), rs.getBigDecimal("v").subtract(rs.getBigDecimal("c"))));
    }

    private List<ItemTotal> topItems(String scope, MapSqlParameterSource p, int limit) {
        return db.query("select oi.item_name, sum(oi.quantity) q, sum(oi.unit_price * oi.quantity) r from order_item oi join orders o on o.id = oi.order_id where " + scope +
                        " and o.status = 'COMPLETED' and o.completed_at >= :from and o.completed_at < :to and not oi.cancelled group by oi.item_name order by q desc, r desc limit " + limit,
                p, (rs, i) -> new ItemTotal(rs.getString(1), rs.getLong(2), rs.getBigDecimal(3)));
    }
}
