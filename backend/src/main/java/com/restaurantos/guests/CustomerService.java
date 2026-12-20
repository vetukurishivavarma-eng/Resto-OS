package com.restaurantos.guests;

import com.restaurantos.orders.Order;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;

/** Loyalty: every paid bill with a phone number counts as a visit and earns 1 point per Rs 100. */
@Service
public class CustomerService {
    private final Customer.Repo customers;
    private final JdbcTemplate jdbc;

    public CustomerService(Customer.Repo customers, JdbcTemplate jdbc) { this.customers = customers; this.jdbc = jdbc; }

    /** Idempotent per order (customer_visit has the order as its key). */
    public void recordVisit(Order o) {
        String phone = normalise(o.customerPhone);
        if (phone == null) return;
        var c = customers.findByTenantIdAndPhone(o.tenantId, phone).orElseGet(() -> {
            var n = new Customer();
            n.tenantId = o.tenantId;
            n.phone = phone;
            return customers.saveAndFlush(n);
        });
        int inserted = jdbc.update("insert into customer_visit(order_id, customer_id) values (?, ?) on conflict do nothing", o.id, c.id);
        if (inserted == 0) return;
        if (o.customerName != null && c.name == null) c.name = o.customerName;
        c.visits++;
        c.totalSpent = c.totalSpent.add(o.total);
        c.points += o.total.divide(BigDecimal.valueOf(100), 0, RoundingMode.DOWN).intValue();
        c.lastVisit = Instant.now();
    }

    /** Keep the last 10 digits so "+91 98480 12345" and "9848012345" are the same guest. */
    static String normalise(String phone) {
        if (phone == null) return null;
        String d = phone.replaceAll("\\D", "");
        return d.length() < 10 ? null : d.substring(d.length() - 10);
    }
}
