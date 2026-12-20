package com.restaurantos.guests;

import com.restaurantos.auth.Ctx;
import com.restaurantos.auth.Perm;
import com.restaurantos.common.ApiException;
import jakarta.validation.constraints.Size;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;

/** Regulars (loyalty) and guest feedback, for the owner. */
@RestController
@RequestMapping("/api")
public class GuestsController {
    private final Customer.Repo customers;
    private final NamedParameterJdbcTemplate db;

    public GuestsController(Customer.Repo customers, NamedParameterJdbcTemplate db) { this.customers = customers; this.db = db; }

    public record CustomerReq(@Size(max = 120) String name, LocalDate birthday) {}
    public record FeedbackView(UUID id, int rating, String comment, Instant createdAt, long orderNo, String tableLabel, String customerName, String customerPhone) {}
    public record FeedbackSummary(double average, long count, long happy, long unhappy, List<FeedbackView> recent) {}

    @GetMapping("/customers")
    @Transactional(readOnly = true)
    public List<Customer> list() {
        Ctx ctx = Ctx.get();
        ctx.require(Perm.REPORTS_VIEW);
        return customers.findTop500ByTenantIdOrderByLastVisitDesc(ctx.tenantId());
    }

    /** For the till: is this phone a regular? Returns 204 when not. */
    @GetMapping("/customers/lookup")
    @Transactional(readOnly = true)
    public org.springframework.http.ResponseEntity<Customer> lookup(@RequestParam String phone) {
        Ctx ctx = Ctx.get();
        ctx.require(Perm.ORDER_TAKE);
        String p = CustomerService.normalise(phone);
        return p == null ? org.springframework.http.ResponseEntity.noContent().build()
                : customers.findByTenantIdAndPhone(ctx.tenantId(), p).map(org.springframework.http.ResponseEntity::ok).orElseGet(() -> org.springframework.http.ResponseEntity.noContent().build());
    }

    @PutMapping("/customers/{id}")
    @Transactional
    public Customer update(@PathVariable UUID id, @RequestBody CustomerReq r) {
        Ctx ctx = Ctx.get();
        ctx.require(Perm.REPORTS_VIEW);
        var c = customers.findByIdAndTenantId(id, ctx.tenantId()).orElseThrow(() -> ApiException.notFound("Customer"));
        c.name = r.name() == null || r.name().isBlank() ? null : r.name().trim();
        c.birthday = r.birthday();
        return c;
    }

    @GetMapping("/feedback")
    @Transactional(readOnly = true)
    public FeedbackSummary feedback(@RequestParam(defaultValue = "30") int days) {
        Ctx ctx = Ctx.get();
        ctx.require(Perm.REPORTS_VIEW);
        var p = new MapSqlParameterSource("outlet", ctx.outlet()).addValue("from", Timestamp.from(Instant.now().minus(Math.max(1, Math.min(days, 365)), ChronoUnit.DAYS)));
        var recent = db.query("""
                select f.id, f.rating, f.comment, f.created_at, o.order_no, t.label, o.customer_name, o.customer_phone
                from feedback f join orders o on o.id = f.order_id left join dining_table t on t.id = o.table_id
                where f.outlet_id = :outlet and f.created_at >= :from order by f.created_at desc limit 200""", p,
                (rs, i) -> new FeedbackView(rs.getObject(1, UUID.class), rs.getInt(2), rs.getString(3), rs.getTimestamp(4).toInstant(),
                        rs.getLong(5), rs.getString(6), rs.getString(7), rs.getString(8)));
        long n = recent.size();
        double avg = n == 0 ? 0 : recent.stream().mapToInt(FeedbackView::rating).average().orElse(0);
        return new FeedbackSummary(BigDecimal.valueOf(avg).setScale(1, java.math.RoundingMode.HALF_UP).doubleValue(), n,
                recent.stream().filter(f -> f.rating() >= 4).count(), recent.stream().filter(f -> f.rating() <= 3).count(), recent);
    }
}
