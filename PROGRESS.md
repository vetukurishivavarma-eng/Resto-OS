# Progress

## RESUME HERE (2026-12-20)

**Live:** https://restaurantos-3s0r.onrender.com
- Render free plan, Singapore; service `srv-dcjpg040916s73bkvhd0`; auto-deploys from `main`.
- Database: free Render Postgres `dpg-dcjpfhqfngtc73elhgrg-a`. It expires around **2027-01-19**: move to a paid plan or another database before then.
- External access to the database is off. Keep it off.
- Live commit: `fa3a0fc`. `phase2` has `main` merged in and compiles.

### Built and live
- **Phase 1:** POS, waiter app, kitchen display (KDS), billing with GST, reports, setup wizard.
- **Swiggy / Zomato:** orders are entered by hand at the POS. Channel, platform order ID and commission % (set in Settings); "Paid on app" payment method.
- **Live floor map** (owner home, `/app`):
  - Guest QR calls (`/t/:token`) with a call limit; frustrated-guest animation when it runs over.
  - Wait states per seated table: order / food / serve / bill.
  - Targets per outlet in Settings.
- **Growth features** (migration V1_5):
  - Guests order from the table QR (waiter confirms with "Send to kitchen") and pay by UPI deep link (outlet UPI ID).
  - **Scan-to-arrive:** a logged-in staff member opening `/t/:token` checks in at that table (POST `/api/tables/scan/{token}`). No NFC needed; an NFC sticker holding the same URL also works.
  - Feedback after the bill: 4–5★ get the restaurant's Google review link (Settings → Restaurant), 1–3★ stay private. Shown on the Guests → Feedback tab.
  - Loyalty by phone: customer and customer_visit tables, filled when a bill is settled. 1 point per ₹100, every 5th visit free (display only; the cashier applies the discount by hand). Birthday and lapsed lists, offers sent through wa.me links. Regular chip at the POS.
  - Bookings and waitlist at `/app/bookings`; WhatsApp through wa.me click-to-chat (staff press send, no API).
  - Waiter sections: `dining_table.waiter_id`. Calls go to that waiter first and to everyone once over the call limit. Leaderboard at `/api/table-calls/leaderboard`.
  - Dish prep time: `menu_item.prep_minutes`. A KOT's target is its slowest dish; the KDS counts down. Reports → Kitchen speed.
  - Portions board: `menu_item.stock_left`. Each KOT counts it down; at 0 the dish is sold out.
  - Own online ordering at `/o/:outletToken`, turned on per outlet in Settings, with a tracking page. Orders arrive unsent for the counter to confirm.
  - WhatsApp day close (Reports → Day close).
  - Landing page at `/` for logged-out visitors: animated floor sim, features, pricing, Book a demo.
  - Demo "Start a dinner rush" (POST `/api/demo/rush`, demo tenant only).
  - 14-day trial for self-service sign-ups (`tenant.trial_ends_at`, banner in the owner shell).
  - "Paste your menu" in the setup wizard (`lib/menuImport.ts`, with a test); QR cards are offered at the end of setup.
- **Demo seed:** creates the demo on first start. `growthExtras()` tops up an existing demo once, keyed on `demo.waiter2` not existing.

### Waiting on the user
- **Pricing:** placeholder ₹999 / ₹1,999 / "Let's talk", in `PLANS` in `frontend/src/features/landing/LandingPage.tsx`.
- **"Book a demo" leads:** stored in `demo_request`. Read them with GET `/api/platform/demo-requests` and header `X-Admin-Key`. Needs env `PLATFORM_ADMIN_KEY` on Render (not set, so the endpoint returns 404). Alternative: forward leads to email or WhatsApp.
- **Menu import from a photo or PDF:** needs an OCR/LLM provider and key; paste-text only for now.
- **Rotate the Render API key** that was pasted in chat.

### Next
- **Phase 2 inventory** (recipes, stock ledger, purchasing, suppliers) on branch `phase2`. Its own notes are in `PROGRESS.md` on that branch, starting at "Next, in order": InventoryController, then PurchasingService, then seed, tests and frontend. When it merges, the portions board (`stock_left`) can stay as the quick tonight's-count tool.
- **Nice-to-haves:**
  - Points redemption as a real discount type.
  - Cancelled items give portions back.
  - Code-split the 1 MB JS bundle.

### Dev notes
- **Local DB:** PG17 on port 55433 (`scripts/dev-db.sh`, user and password `postgres`). DBs `restaurantos` (dev) and `restaurantos_test` (wiped by tests).
- **Tests:** backend `./mvnw test` (11); frontend `npx vitest run` (4), `npx tsc -b`, `npm run build`.
- **Release:** commit to `main` and push (Render auto-deploys), then merge `main` into `phase2` and push.
- **Gotchas:**
  - psql `-c` with several statements runs as one transaction.
  - The "Started" log line prints before the demo seeder finishes.
  - API JSON leaves out null fields.
  - `.perforated` is a 6px divider strip, not a card style.
- Commits carry no AI attribution.

---

# Phase 2 notes (branch phase2)

## RESUME HERE (2026-12-13)

**Phase 1:** done and on `main` (`7355a48`). See README for how to run it, demo logins and test results.

**Phase 2** (recipes, inventory, stock movements, purchasing, suppliers, wastage): in progress on branch `phase2`.
It compiles, and all 7 Phase 1 tests still pass.

### Done
- `V2__phase2_inventory.sql`:
  - ingredient, stock (per outlet, with minimum), stock_movement (ledger)
  - recipe and recipe_ingredient (per dish, optionally per size)
  - wastage_record, stock_count and its lines
  - supplier, purchase_order and its items
  - goods_receipt and its items (batch no., expiry date)
  - ingredient_price_change, supplier_payment
  - outlet PO and GRN number counters
- `inventory/InventoryService`:
  - `move()` is the only way stock changes. It updates the balance and writes a ledger row.
  - `consumeForOrder()` runs when an order completes (hooked into `OrderService.transition`). It deducts recipe ingredients once per order; unique index `uq_consumption_once`.
  - Ingredients CRUD (opening stock; cost change logged).
  - Stock list: low/out status, days left at the last 7 days' use, batches near expiry (worked out oldest-first).
  - Adjust, wastage (an ingredient, or whole portions of a dish via its recipe), transfer between outlets, stock count (expected vs counted, variance in ₹).
  - Movement history, price history.
  - Recipes: list with cost per portion; save or replace.
  - `summary()`: food cost today, wastage vs 7-day average, low stock, pending purchase orders, alerts that explain their numbers.
- New permissions: `INVENTORY_MANAGE`, `PURCHASE_MANAGE`, `PURCHASE_APPROVE`. Owners and managers get them by default.

### Next, in order
1. `InventoryController` (`/api/inventory/...`, `/api/recipes`).
2. `PurchasingService` and controller:
   - Suppliers: CRUD, balance (deliveries − payments), history.
   - Purchase orders: Draft → Pending approval → Approved → Ordered → Partly received / Received, or Cancelled. Approving needs `PURCHASE_APPROVE`.
   - Goods received (with or without a PO): adds stock, updates the ingredient cost, logs price changes, updates PO received quantities. Idempotent via request id.
   - Supplier payments.
   - Purchase suggestions: (minimum + 3 days' use) − stock − already on order, with the reason shown.
3. Add `InventoryService.summary` to `ReportService.overview`.
4. Demo seed:
   - Ingredients with prices.
   - Recipes for all 27 dishes; the Full size is the Half recipe scaled up.
   - Suppliers, past deliveries, wastage, one PO waiting for approval, one ordered.
   - Backdate consumption movements in `history()`.
5. Tests: deducted once on retry, GRN updates stock and cost, approval permissions, transfer isolation.
6. Frontend:
   - Inventory, Recipes, Purchasing and Suppliers pages.
   - Navigation and types.
   - Replace the overview's "not tracked yet" card.
7. Update the README, browser-check, merge `phase2` into `main`, and push.

### Dev notes
- DB: `scripts/dev-db.sh` (Postgres 17 on :55433). After pulling a new migration, either let Flyway apply it, or drop and recreate `restaurantos` to reseed.
- Commits carry no AI attribution.
