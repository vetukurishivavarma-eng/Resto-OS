# Progress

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
