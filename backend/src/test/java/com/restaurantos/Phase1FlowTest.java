package com.restaurantos;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.flyway.FlywayMigrationStrategy;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

/**
 * Acceptance workflows 1-8, 10 and 12 from the spec, through the real HTTP API against PostgreSQL.
 * Runs on the throwaway test database (scripts/dev-db.sh), which is wiped first.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class Phase1FlowTest {

    @TestConfiguration
    static class CleanDb {
        @Bean
        FlywayMigrationStrategy cleanMigrate() {
            return (Flyway f) -> { f.clean(); f.migrate(); };
        }
    }

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate jdbc;

    String owner, waiter, kitchen, cashier, outlet;
    String biryaniId, biryaniFullId, raitaId, lassiId, naanId;
    List<String> tableIds = new ArrayList<>();

    // ---------- helpers ----------

    record Res(int status, JsonNode body) {}

    Res call(MockHttpServletRequestBuilder req, String token, Object body) throws Exception {
        if (token != null) req.header("Authorization", "Bearer " + token);
        if (outlet != null) req.header("X-Outlet-Id", outlet);
        if (body != null) req.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body));
        var r = mvc.perform(req).andReturn().getResponse();
        String s = r.getContentAsString();
        return new Res(r.getStatus(), s.isEmpty() ? null : json.readTree(s));
    }

    JsonNode ok(MockHttpServletRequestBuilder req, String token, Object body) throws Exception {
        Res r = call(req, token, body);
        assertTrue(r.status() < 300, () -> "Expected success, got " + r.status() + " " + r.body());
        return r.body();
    }

    String login(String user, String pw) throws Exception {
        return ok(post("/api/auth/login"), null, Map.of("username", user, "password", pw)).get("accessToken").asText();
    }

    Map<String, Object> line(String itemId, String variantId, int qty, String... addOns) {
        var m = new HashMap<String, Object>();
        m.put("menuItemId", itemId);
        m.put("variantId", variantId);
        m.put("quantity", qty);
        m.put("addOnIds", List.of(addOns));
        return m;
    }

    @BeforeAll
    void setUp() throws Exception {
        // 1. Owner creates a restaurant (signup + setup wizard)
        owner = ok(post("/api/auth/signup"), null, Map.of("restaurantName", "Test Dhaba", "ownerName", "Test Owner",
                "username", "owner@test.local", "password", "secret123")).get("accessToken").asText();
        var me = ok(post("/api/onboarding"), owner, Map.of(
                "restaurant", Map.of("name", "Test Dhaba", "restaurantType", "CASUAL_DINING", "gstin", "36AABCT1234F1Z5", "currency", "INR"),
                "outlet", Map.of("name", "Main", "city", "Hyderabad", "stateCode", "36", "invoicePrefix", "TD"),
                "tax", Map.of("name", "GST 5%", "ratePct", 5, "inclusive", false, "splitCgstSgst", true),
                "categories", List.of("Biryani", "Drinks"),
                "items", List.of(Map.of("name", "Sweet Lassi", "category", "Drinks", "price", 90, "foodType", "VEG", "station", "BEVERAGE"),
                        Map.of("name", "Butter Naan", "category", "Breads", "price", 60, "foodType", "VEG", "station", "GRILL")),
                // 3. Owner adds employees with roles
                "staff", List.of(Map.of("name", "W", "username", "waiter@test.local", "password", "secret123", "role", "WAITER"),
                        Map.of("name", "K", "username", "kitchen@test.local", "password", "secret123", "role", "KITCHEN"),
                        Map.of("name", "C", "username", "cashier@test.local", "password", "secret123", "role", "CASHIER")),
                "tables", Map.of("prefix", "T", "count", 4, "seats", 4, "areaName", "Indoor")));
        assertTrue(me.get("restaurant").get("onboardingComplete").asBoolean());
        outlet = me.get("outlets").get(0).get("id").asText();

        // 2. Owner creates a menu item with variants + add-on (recipes arrive in Phase 2)
        var cats = ok(get("/api/menu"), owner, null).get("categories");
        String biryaniCat = null;
        for (var c : cats) if (c.get("name").asText().equals("Biryani")) biryaniCat = c.get("id").asText();
        biryaniId = ok(post("/api/menu/items"), owner, Map.of("categoryId", biryaniCat, "name", "Chicken Biryani", "price", 220, "foodType", "NON_VEG",
                "station", "KITCHEN", "variants", List.of(Map.of("name", "Half", "price", 220), Map.of("name", "Full", "price", 380)),
                "addOns", List.of(Map.of("name", "Extra raita", "price", 30)))).get("id").asText();
        for (var i : ok(get("/api/menu"), owner, null).get("items")) {
            switch (i.get("name").asText()) {
                case "Chicken Biryani" -> {
                    biryaniFullId = i.get("variants").get(1).get("id").asText();
                    raitaId = i.get("addOns").get(0).get("id").asText();
                }
                case "Sweet Lassi" -> lassiId = i.get("id").asText();
                case "Butter Naan" -> naanId = i.get("id").asText();
            }
        }
        for (var t : ok(get("/api/tables"), owner, null)) tableIds.add(t.get("id").asText());
        assertEquals(4, tableIds.size());

        waiter = login("waiter@test.local", "secret123");
        kitchen = login("kitchen@test.local", "secret123");
        cashier = login("cashier@test.local", "secret123");
    }

    @Test
    void waiterToKitchenToCashierToOwner() throws Exception {
        // 4. Waiter creates a table order and sends the KOT
        var order = ok(post("/api/orders"), waiter, Map.of("type", "DINE_IN", "tableId", tableIds.get(0), "guests", 2, "sendToKitchen", true,
                "items", List.of(line(biryaniId, biryaniFullId, 2, raitaId), line(lassiId, null, 2), line(naanId, null, 3))));
        String orderId = order.get("id").asText();
        assertEquals("CONFIRMED", order.get("status").asText());
        assertEquals(3, order.get("tickets").size(), "one KOT per station: kitchen, beverage, grill");
        // (380+30)*2 + 90*2 + 60*3 = 1180 ; 5% = 59 ; total 1239
        assertEquals(1180.0, order.get("subtotal").asDouble());
        assertEquals(59.0, order.get("taxTotal").asDouble());
        assertEquals(1239.0, order.get("total").asDouble());

        // 5. Kitchen receives the KOT
        assertEquals("FOOD", waitingFor(tableIds.get(0))); // floor map: guests are waiting on the kitchen
        var board = ok(get("/api/kitchen/tickets"), kitchen, null);
        assertEquals(3, board.size());
        var kitchenTicket = findTicket(board, "KITCHEN");
        assertEquals("T1", kitchenTicket.get("tableLabel").asText());
        assertEquals("Chicken Biryani (Full) + Extra raita", kitchenTicket.get("items").get(0).get("name").asText());

        // 6. Chef updates status; 7. waiter sees it
        ok(post("/api/kitchen/tickets/" + kitchenTicket.get("id").asText() + "/accept"), kitchen, null);
        ok(post("/api/kitchen/tickets/" + kitchenTicket.get("id").asText() + "/start"), kitchen, null);
        assertEquals("PREPARING", ok(get("/api/orders/" + orderId), waiter, null).get("status").asText());
        for (var t : board) ok(post("/api/kitchen/tickets/" + t.get("id").asText() + "/ready"), kitchen, null);
        assertEquals("READY", ok(get("/api/orders/" + orderId), waiter, null).get("status").asText());
        assertEquals("READY_TO_SERVE", tableState(tableIds.get(0)));
        assertEquals("SERVE", waitingFor(tableIds.get(0)));
        ok(post("/api/orders/" + orderId + "/served"), waiter, null);
        assertNull(waitingFor(tableIds.get(0))); // eating: nothing to wait for
        ok(post("/api/orders/" + orderId + "/request-bill"), waiter, null);
        assertEquals("BILL_REQUESTED", tableState(tableIds.get(0)));
        assertEquals("BILL", waitingFor(tableIds.get(0)));

        // 8. Cashier generates and settles the bill: cash (with change) + UPI
        var bill = ok(post("/api/orders/" + orderId + "/bill"), cashier, null);
        assertEquals("TD-000001", bill.get("invoice").get("invoiceNo").asText());
        assertEquals(29.5, bill.get("invoice").get("cgst").asDouble());
        assertEquals(29.5, bill.get("invoice").get("sgst").asDouble());
        var settled = ok(post("/api/orders/" + orderId + "/settle"), cashier, Map.of("payments", List.of(
                Map.of("method", "CASH", "amount", 739, "tendered", 800), Map.of("method", "UPI", "amount", 500, "reference", "UTR123"))));
        assertEquals("COMPLETED", settled.get("order").get("status").asText());
        assertEquals("PAID", settled.get("order").get("paymentStatus").asText());
        assertEquals(61.0, settled.get("order").get("payments").get(0).get("changeGiven").asDouble());
        assertEquals("FREE", tableState(tableIds.get(0)));
        var transitions = new ArrayList<String>();
        settled.get("order").get("history").forEach(h -> transitions.add(h.get("toStatus").asText()));
        assertEquals(List.of("CREATED", "CONFIRMED", "PREPARING", "READY", "COMPLETED"), transitions);

        // 10. Owner sees updated sales
        var overview = ok(get("/api/reports/overview"), owner, null);
        assertTrue(overview.get("todaySales").asDouble() >= 1239.0);
        var day = ok(get("/api/reports/day?date=" + LocalDate.now(ZoneId.of("Asia/Kolkata"))), owner, null);
        assertEquals(day.get("netSales").asDouble(), day.get("collected").asDouble() - day.get("refunded").asDouble(), 0.001);

        // Completed bills are immutable for everyone
        assertEquals(409, call(post("/api/orders/" + orderId + "/items"), owner, Map.of("items", List.of(line(lassiId, null, 1)))).status());

        // Refund by owner is audited
        ok(post("/api/orders/" + orderId + "/refund"), owner, Map.of("method", "CASH", "amount", 90, "reason", "Lassi spilled"));
        assertEquals(1, jdbc.queryForObject("select count(*) from audit_log where action = 'REFUND'", Integer.class));
    }

    @Test
    void retriedRequestsAreAppliedExactlyOnce() throws Exception {
        var body = Map.of("type", "TAKEAWAY", "sendToKitchen", true, "clientRequestId", "device-1:order-42", "items", List.of(line(lassiId, null, 1)));
        var created = ok(post("/api/orders"), cashier, body);
        String a = created.get("id").asText();
        double total = created.get("total").asDouble(); // 90 + 5% = 94.50, rounded off to 95
        assertEquals(95.0, total);
        String b = ok(post("/api/orders"), cashier, body).get("id").asText();
        assertEquals(a, b);
        assertEquals(1, jdbc.queryForObject("select count(*) from orders where client_request_id = 'device-1:order-42'", Integer.class));
        assertEquals(1, jdbc.queryForObject("select count(*) from kitchen_ticket where order_id = ?::uuid", Integer.class, a));

        var pay = Map.of("clientRequestId", "device-1:pay-42", "payments", List.of(Map.of("method", "UPI", "amount", total)));
        ok(post("/api/orders/" + a + "/settle"), cashier, pay);
        var again = ok(post("/api/orders/" + a + "/settle"), cashier, pay); // replay after a lost response
        assertEquals(total, again.get("order").get("paidTotal").asDouble());
        assertEquals(1, again.get("order").get("payments").size());
    }

    @Test
    void swiggyAndZomatoOrdersCarryRefAndCommission() throws Exception {
        var saved = ok(put("/api/outlets/" + outlet), owner, Map.of("name", "Main", "city", "Hyderabad", "stateCode", "36", "invoicePrefix", "TD", "swiggyCommissionPct", 20, "zomatoCommissionPct", 25, "waitFoodMin", 30));
        assertEquals(30, saved.get("waitFoodMin").asInt());
        assertEquals(400, call(put("/api/outlets/" + outlet), owner, Map.of("name", "Main", "waitFoodMin", 0)).status());
        var lassi = List.of(line(lassiId, null, 1));
        assertEquals(400, call(post("/api/orders"), cashier, Map.of("type", "DELIVERY", "channel", "SWIGGY", "items", lassi)).status()); // no platform order id
        assertEquals(400, call(post("/api/orders"), cashier, Map.of("type", "TAKEAWAY", "channel", "SWIGGY", "platformOrderRef", "X1", "items", lassi)).status());

        var sw = ok(post("/api/orders"), cashier, Map.of("type", "DELIVERY", "channel", "SWIGGY", "platformOrderRef", "SW-881", "sendToKitchen", true, "items", lassi));
        assertEquals(20.0, sw.get("commissionPct").asDouble());
        assertEquals(409, call(post("/api/orders"), cashier, Map.of("type", "DELIVERY", "channel", "SWIGGY", "platformOrderRef", "sw-881", "items", lassi)).status());

        String direct = ok(post("/api/orders"), cashier, Map.of("type", "TAKEAWAY", "items", lassi)).get("id").asText();
        assertEquals(400, call(post("/api/orders/" + direct + "/settle"), cashier, Map.of("payments", List.of(Map.of("method", "PLATFORM", "amount", 95)))).status());

        ok(post("/api/orders/" + sw.get("id").asText() + "/settle"), cashier, Map.of("payments", List.of(Map.of("method", "PLATFORM", "amount", 95))));
        JsonNode swiggy = null;
        for (var c : ok(get("/api/reports/overview"), owner, null).get("channels")) if (c.get("channel").asText().equals("SWIGGY")) swiggy = c;
        assertEquals(1, swiggy.get("orders").asInt());
        assertEquals(19.0, swiggy.get("commission").asDouble()); // 20% of 95
        assertEquals(76.0, swiggy.get("net").asDouble());
    }

    @Test
    void guestCallsWaiterAndWaiterTapsTableOnArrival() throws Exception {
        var table = ok(get("/api/tables"), owner, null).get(3);
        String token = table.get("publicToken").asText(), tableId = table.get("id").asText();
        assertEquals(404, call(get("/api/public/t/not-a-real-token"), null, null).status());

        var page = ok(get("/api/public/t/" + token), null, null); // no login
        assertEquals("Test Dhaba", page.get("restaurant").asText());
        assertTrue(page.get("menu").get("items").size() > 0);

        var first = ok(post("/api/public/t/" + token + "/call"), null, Map.of("reason", "ORDER"));
        var again = ok(post("/api/public/t/" + token + "/call"), null, Map.of("reason", "BILL"));
        assertEquals(first.get("id").asText(), again.get("id").asText()); // second tap keeps the original clock
        var open = ok(get("/api/table-calls/today"), waiter, null);
        assertTrue(open.get(0).get("arrivedAt") == null || open.get(0).get("arrivedAt").isNull());

        var arrived = ok(post("/api/tables/" + tableId + "/arrive"), waiter, null);
        assertEquals("W", arrived.get("arrivedBy").asText());
        assertTrue(arrived.get("responseSeconds").asInt() >= 0);
        assertEquals(403, call(post("/api/tables/" + tableId + "/arrive"), kitchen, null).status());
        // scanning the table QR while logged in = arriving (no NFC needed)
        String second = ok(post("/api/public/t/" + token + "/call"), null, Map.of("reason", "HELP")).get("id").asText();
        assertEquals(403, call(post("/api/tables/scan/" + token), kitchen, null).status());
        var scan = ok(post("/api/tables/scan/" + token), waiter, null);
        assertEquals(tableId, scan.get("tableId").asText());
        assertEquals(second, scan.get("call").get("id").asText());
        assertTrue(scan.get("call").get("arrivedAt").isTextual());
        assertFalse(ok(post("/api/tables/scan/" + token), waiter, null).hasNonNull("call")); // nothing open: still fine
        assertEquals("HELP", ok(get("/api/public/t/" + token), null, null).get("call").get("reason").asText()); // guest sees "waiter is here" for the latest call
    }

    @Test
    void guestOrdersFromTableRatesTheBillAndEarnsPoints() throws Exception {
        var table = ok(get("/api/tables"), owner, null).get(1);
        String token = table.get("publicToken").asText(), tableId = table.get("id").asText();
        ok(put("/api/restaurant"), owner, Map.of("name", "Test Dhaba", "googleReviewUrl", "https://g.page/r/test-review"));
        assertEquals(400, call(put("/api/restaurant"), owner, Map.of("name", "Test Dhaba", "googleReviewUrl", "javascript:alert(1)")).status());

        // guest orders from the QR: lands on the bill, not in the kitchen, and rings the waiter
        var page = ok(post("/api/public/t/" + token + "/order"), null, Map.of("items", List.of(line(lassiId, null, 2)), "clientRequestId", "qr-1", "guests", 2));
        assertTrue(page.get("order").get("waitingToConfirm").asBoolean());
        assertEquals("ORDER", page.get("call").get("reason").asText());
        assertEquals("ORDER", waitingFor(tableId));
        String orderId = jdbc.queryForObject("select id::text from orders where table_id = ?::uuid and status <> 'COMPLETED'", String.class, tableId);
        assertEquals("TABLE_QR", ok(get("/api/orders/" + orderId), waiter, null).get("source").asText());
        assertEquals(0, jdbc.queryForObject("select count(*) from kitchen_ticket where order_id = ?::uuid", Integer.class, orderId));
        ok(post("/api/public/t/" + token + "/order"), null, Map.of("items", List.of(line(naanId, null, 1)))); // more, same bill
        ok(post("/api/orders/" + orderId + "/kot"), waiter, Map.of());                                       // waiter confirms
        assertEquals("FOOD", waitingFor(tableId));
        assertFalse(ok(get("/api/public/t/" + token), null, null).get("order").get("waitingToConfirm").asBoolean());
        assertEquals(400, call(post("/api/public/t/" + token + "/feedback"), null, Map.of("rating", 5)).status()); // nothing paid yet

        // paid with a phone number: a visit and points for the regular
        jdbc.update("update orders set customer_phone = '+91 98480 11111' where id = ?::uuid", orderId);
        double total = ok(post("/api/orders/" + orderId + "/bill"), cashier, null).get("order").get("total").asDouble();
        ok(post("/api/orders/" + orderId + "/settle"), cashier, Map.of("payments", List.of(Map.of("method", "UPI", "amount", total))));
        var regular = ok(get("/api/customers"), owner, null).get(0);
        assertEquals("9848011111", regular.get("phone").asText());
        assertEquals(1, regular.get("visits").asInt());
        assertEquals((int) (total / 100), regular.get("points").asInt());
        assertEquals(403, call(get("/api/customers"), waiter, null).status());

        // feedback: offered after the bill, once; 4-5 stars get the review link, low ratings stay private
        assertEquals(orderId, ok(get("/api/public/t/" + token), null, null).get("feedbackOrderId").asText());
        assertEquals("https://g.page/r/test-review", ok(post("/api/public/t/" + token + "/feedback"), null, Map.of("rating", 5, "comment", "Lovely")).get("googleReviewUrl").asText());
        assertEquals(409, call(post("/api/public/t/" + token + "/feedback"), null, Map.of("rating", 1)).status());
        assertEquals(5.0, ok(get("/api/feedback"), owner, null).get("average").asDouble());
    }

    @Test
    void onlineOrderingPortionsBookingsAndDemoGuards() throws Exception {
        var o = ok(put("/api/outlets/" + outlet), owner, Map.of("name", "Main", "onlineOrdering", true, "upiId", "testdhaba@okicici"));
        String shop = jdbc.queryForObject("select public_token from outlet where id = ?::uuid", String.class, outlet);
        assertEquals("testdhaba@okicici", ok(get("/api/public/o/" + shop), null, null).get("upiId").asText());
        assertEquals(400, call(put("/api/outlets/" + outlet), owner, Map.of("name", "Main", "upiId", "not a upi")).status());
        var placed = ok(post("/api/public/o/" + shop + "/order"), null, Map.of("type", "TAKEAWAY", "name", "Guest", "phone", "9848022222",
                "items", List.of(line(naanId, null, 2)), "clientRequestId", "web-1"));
        assertEquals("RECEIVED", placed.get("status").asText());
        assertEquals("ONLINE", ok(get("/api/orders/" + placed.get("id").asText()), cashier, null).get("source").asText());
        assertEquals(400, call(post("/api/public/o/" + shop + "/order"), null, Map.of("type", "DELIVERY", "name", "G", "phone", "9848022222",
                "items", List.of(line(naanId, null, 1)), "clientRequestId", "web-2")).status()); // no address
        ok(put("/api/outlets/" + outlet), owner, Map.of("name", "Main", "onlineOrdering", false));
        assertEquals(404, call(get("/api/public/o/" + shop), null, null).status());

        // portions board: counts down per KOT, sells out at zero
        var lassi = ok(get("/api/menu"), owner, null).get("items");
        JsonNode l = null;
        for (var i : lassi) if (i.get("id").asText().equals(lassiId)) l = i;
        ok(put("/api/menu/items/" + lassiId), owner, Map.of("categoryId", l.get("categoryId").asText(), "name", "Sweet Lassi", "price", 90, "stockLeft", 2, "prepMinutes", 5));
        assertEquals(409, call(post("/api/orders"), cashier, Map.of("type", "TAKEAWAY", "items", List.of(line(lassiId, null, 3)))).status());
        ok(post("/api/orders"), cashier, Map.of("type", "TAKEAWAY", "sendToKitchen", true, "items", List.of(line(lassiId, null, 2))));
        assertEquals(409, call(post("/api/orders"), cashier, Map.of("type", "TAKEAWAY", "items", List.of(line(lassiId, null, 1)))).status());
        assertEquals(5, jdbc.queryForObject("select k.target_minutes from kitchen_ticket k join kitchen_ticket_item i on i.ticket_id = k.id join order_item oi on oi.id = i.order_item_id where oi.menu_item_id = ?::uuid order by k.created_at desc limit 1", Integer.class, lassiId));
        ok(put("/api/menu/items/" + lassiId), owner, Map.of("categoryId", l.get("categoryId").asText(), "name", "Sweet Lassi", "price", 90, "available", true));
        assertNotNull(ok(get("/api/reports/kitchen"), owner, null).get("hours"));

        // bookings and waitlist
        assertEquals(400, call(post("/api/reservations"), waiter, Map.of("kind", "BOOKING", "name", "R", "partySize", 4)).status()); // no time
        String w = ok(post("/api/reservations"), waiter, Map.of("kind", "WAITLIST", "name", "Walk-in", "phone", "9848033333", "partySize", 3)).get("id").asText();
        ok(post("/api/reservations/" + w + "/status"), waiter, Map.of("status", "SEATED", "tableId", tableIds.get(3)));
        assertEquals("SEATED", ok(get("/api/reservations"), waiter, null).get(0).get("status").asText());
        assertEquals(403, call(get("/api/reservations"), kitchen, null).status());

        assertTrue(ok(get("/api/table-calls/leaderboard"), owner, null).isArray());
        assertEquals(404, call(post("/api/demo/rush"), owner, null).status()); // only the demo restaurant
        assertEquals(404, call(get("/api/platform/demo-requests"), null, null).status()); // no admin key configured
        ok(post("/api/public/demo-request"), null, Map.of("name", "A", "restaurant", "B", "phone", "9848044444"));
        String fresh = ok(post("/api/auth/signup"), null, Map.of("restaurantName", "Trial", "ownerName", "T", "username", "trial@test.local", "password", "secret123"))
                .get("user").get("restaurant").get("trialEndsAt").asText();
        assertTrue(fresh.startsWith("20"));
    }

    @Test
    void rolesAndOutletsAreIsolated() throws Exception {
        String orderId = ok(post("/api/orders"), waiter, Map.of("type", "DINE_IN", "tableId", tableIds.get(2), "sendToKitchen", true,
                "items", List.of(line(lassiId, null, 1)))).get("id").asText();

        // one running order per table
        assertEquals(409, call(post("/api/orders"), waiter, Map.of("type", "DINE_IN", "tableId", tableIds.get(2), "items", List.of(line(lassiId, null, 1)))).status());
        // 12. waiter can't see financials, give discounts, or remove sent items
        assertEquals(403, call(get("/api/reports/overview"), waiter, null).status());
        assertEquals(403, call(get("/api/reports/day?date=2026-01-01"), waiter, null).status());
        assertEquals(403, call(get("/api/staff"), waiter, null).status());
        assertEquals(403, call(post("/api/orders/" + orderId + "/discount"), waiter, Map.of("type", "PERCENT", "value", 10, "reason", "x")).status());
        String itemId = ok(get("/api/orders/" + orderId), waiter, null).get("items").get(0).get("id").asText();
        assertEquals(403, call(delete("/api/orders/" + orderId + "/items/" + itemId + "?reason=oops"), waiter, null).status());
        // cashier: no discount without a grant, no bill edits after the invoice
        assertEquals(403, call(post("/api/orders/" + orderId + "/discount"), cashier, Map.of("type", "PERCENT", "value", 10, "reason", "x")).status());
        ok(post("/api/orders/" + orderId + "/bill"), cashier, null);
        assertEquals(403, call(delete("/api/orders/" + orderId + "/items/" + itemId + "?reason=oops"), cashier, null).status());
        // kitchen can't take orders
        assertEquals(403, call(post("/api/orders"), kitchen, Map.of("type", "TAKEAWAY", "items", List.of(line(lassiId, null, 1)))).status());
        // owner can do all of it
        ok(post("/api/orders/" + orderId + "/discount"), owner, Map.of("type", "PERCENT", "value", 10, "reason", "Regular guest"));

        // another restaurant can't reach this outlet or this order
        String other = ok(post("/api/auth/signup"), null, Map.of("restaurantName", "Other", "ownerName", "O", "username", "other@test.local", "password", "secret123"))
                .get("accessToken").asText();
        assertEquals(403, call(get("/api/orders/" + orderId), other, null).status()); // X-Outlet-Id is not theirs
        String saved = outlet;
        outlet = null;
        assertEquals(400, call(get("/api/orders/" + orderId), other, null).status()); // no outlet of their own yet
        assertEquals(0, ok(get("/api/outlets"), other, null).size());
        outlet = saved;

        // unauthenticated + deactivated users are rejected
        assertEquals(401, call(get("/api/orders"), null, null).status());
        jdbc.update("update app_user set active = false where username = 'kitchen@test.local'");
        assertEquals(401, call(get("/api/kitchen/tickets"), kitchen, null).status());
        jdbc.update("update app_user set active = true where username = 'kitchen@test.local'");
    }

    JsonNode findTicket(JsonNode board, String station) {
        for (var t : board) if (t.get("station").asText().equals(station)) return t;
        throw new AssertionError("no " + station + " ticket");
    }

    String waitingFor(String tableId) throws Exception {
        for (var t : ok(get("/api/floor"), waiter, null))
            if (t.get("id").asText().equals(tableId)) return t.hasNonNull("waitingFor") ? t.get("waitingFor").asText() : null;
        throw new AssertionError("table missing");
    }

    String tableState(String tableId) throws Exception {
        for (var t : ok(get("/api/floor"), waiter, null)) if (t.get("id").asText().equals(tableId)) return t.get("state").asText();
        throw new AssertionError("table missing");
    }
}
