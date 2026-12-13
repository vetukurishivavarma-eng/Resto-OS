# RestaurantOS

Restaurant operating system for Indian restaurants. It covers the owner console, cashier POS, waiter phone app and kitchen display, all on one backend.

**Phase 1 (this build):** sign-in and roles, restaurant setup wizard, multi-outlet support, menu, tables, POS, waiter ordering, KOTs and the kitchen display, GST billing with split payments, receipts, refunds, day close, the owner dashboard and the audit log.

## Stack

| | |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS 4, Radix primitives (shadcn-style kit in `components/ui`), Lucide, React Router, TanStack Query, Zustand, React Hook Form + Zod, Recharts |
| Backend | Java 21, Spring Boot 3.5, Spring Security + JWT (access token + rotating refresh token), Spring Data JPA, PostgreSQL, Flyway, WebSocket, Bean Validation, springdoc OpenAPI |
| Shape | Modular monolith: one deployable, one package per business module |

## Folder structure

```
restaurantos/
├── scripts/dev-db.sh              local PostgreSQL 17 on port 55433 (data in .pgdata/, git-ignored)
├── backend/
│   ├── pom.xml, mvnw              Maven wrapper; no global Maven needed
│   └── src/main/java/com/restaurantos/
│       ├── auth/                  login, refresh, JWT filter, roles & permissions, rate limit
│       ├── setup/                 restaurant, outlets, taxes, areas, tables, staff, onboarding, demo seed
│       ├── menu/                  categories, items, sizes (variants), add-ons, photos, availability
│       ├── orders/                orders, items, status history, table floor, transfers
│       ├── kitchen/               kitchen tickets (KOTs) per station
│       ├── billing/               bill calculator, invoices, payments, refunds, receipts, reports
│       ├── realtime/              WebSocket push (topic-only events, sent after commit)
│       ├── audit/                 audit log
│       └── common/                errors, web config
│   └── src/main/resources/db/migration/V1__phase1_core.sql
└── frontend/src/
    ├── lib/                       api client, auth store, live updates, formatting, bill preview, cart
    ├── components/                shell, status badges, item-options sheet, ui kit
    └── features/
        ├── auth/                  login (with one-tap demo roles), signup
        ├── setup/                 8-step onboarding wizard
        ├── owner/                 overview, orders, menu, tables, staff, reports, settings
        ├── pos/                   counter POS, payment, discount, receipt print
        ├── waiter/                table floor, phone ordering
        └── kitchen/               kitchen display
```

## Running locally

Needs Java 21, Node 20+ and PostgreSQL 17 binaries (the script expects `C:/Program Files/PostgreSQL/17/bin`; set `PGBIN` to point elsewhere).

```bash
scripts/dev-db.sh                        # starts Postgres on :55433, creates restaurantos + restaurantos_test
cd backend && ./mvnw spring-boot:run     # API on :8080; migrations run and demo data is seeded on first start (~50 s)
cd frontend && npm install && npm run dev   # app on http://localhost:5173 (proxies /api, /ws, /uploads to :8080)
```

API docs: http://localhost:8080/swagger-ui.html (OpenAPI JSON at `/v3/api-docs`).

To start from an empty restaurant instead of the demo, set `DEMO_SEED=false` and use **Create an account**. The setup wizard then walks through the restaurant, outlet, GST, menu, staff and tables.

## Demo logins

Restaurant **Spice Route Kitchen**, outlets Banjara Hills (12 tables) and Kondapur (8 tables). Password for all accounts: `demo1234`. The login page also has one-tap buttons.

| Username | Role | Opens |
|---|---|---|
| demo.owner | Owner | Owner console, both outlets |
| demo.manager | Manager | Owner console without setup, both outlets |
| demo.cashier | Cashier (+ can give discounts) | POS, Banjara Hills |
| demo.cashier2 | Cashier | POS, Kondapur |
| demo.waiter | Waiter | Waiter app, Banjara Hills |
| demo.kitchen | Kitchen | Kitchen display, Banjara Hills |

The seed contains 27 dishes and 6 days of settled orders (so the charts show real figures), 4 settled takeaways today, and three live tables:
- T2: in the kitchen and shown as delayed.
- T5: being cooked.
- R1: food ready.

## Environment

| Variable | Default | |
|---|---|---|
| `PORT` | 8080 | |
| `DB_URL` / `DB_USER` / `DB_PASSWORD` | `jdbc:postgresql://localhost:55433/restaurantos`, postgres, postgres | |
| `JWT_SECRET` | dev-only value | **Must be set in production** (32+ random bytes) |
| `ACCESS_TOKEN_MINUTES` / `REFRESH_TOKEN_DAYS` | 15 / 30 | |
| `APP_TIMEZONE` | Asia/Kolkata | business-day boundaries for reports |
| `UPLOAD_DIR` | `uploads` | dish photos (jpg/png/webp, ≤ 2 MB, checked by file signature) |
| `CORS_ORIGINS` | http://localhost:5173 | comma-separated |
| `DEMO_SEED` | true | seed the demo restaurant if `demo.owner` doesn't exist |
| `TEST_DB_URL` | `…:55433/restaurantos_test` | used by tests; **the tests wipe this database** |

## Database

All tables are created by one Flyway migration, `V1__phase1_core.sql`. Every business table carries `tenant_id`; outlet-level data also carries `outlet_id`.

- **Tenancy & setup:** `tenant`, `restaurant`, `outlet` (holds bill/order/KOT number counters, service charge, round-off, receipt text), `tax_configuration`, `seating_area`, `dining_table`
- **People:** `app_user` (role + extra permissions), `user_outlet`, `refresh_token` (stored as SHA-256 hashes)
- **Menu:** `menu_category`, `menu_item`, `menu_variant`, `add_on`
- **Orders:** `orders` (with optimistic-lock `version`; client request id for idempotency; only one open order per table, enforced by a partial unique index), `order_item` (name, price and tax snapshotted at order time), `order_status_history`
- **Kitchen:** `kitchen_ticket` (one per station per send), `kitchen_ticket_item`
- **Money:** `invoice` (numbered per outlet, e.g. `SRB-000123`), `payment` (cash/card/UPI, idempotent), `refund`
- **Audit:** `audit_log` (discounts, removals after sending, cancellations, refunds, reprints, staff and setup changes)

## API

All endpoints except auth require `Authorization: Bearer <access token>`. Outlet-level calls use the `X-Outlet-Id` header; the server checks that the user works at that outlet. Errors come back as `{ code, message, fields? }` with a plain-English message.

| Area | Endpoints |
|---|---|
| Auth | `POST /api/auth/login · signup · refresh · logout`, `GET /api/auth/me` |
| Setup | `POST /api/onboarding`; `GET/PUT /api/restaurant`; `GET/POST /api/outlets`, `PUT /api/outlets/{id}`; `GET/POST /api/taxes`, `PUT /api/taxes/{id}`; `GET/POST /api/areas`, `PUT/DELETE /api/areas/{id}`; `GET/POST /api/tables`, `POST /api/tables/bulk`, `PUT/DELETE /api/tables/{id}` |
| Staff | `GET/POST /api/staff`, `PUT /api/staff/{id}`, `POST /api/staff/{id}/password` |
| Menu | `GET /api/menu`; `POST /api/menu/categories`, `PUT/DELETE /api/menu/categories/{id}`; `POST /api/menu/items`, `PUT/DELETE /api/menu/items/{id}`, `PATCH /api/menu/items/{id}/availability`, `POST /api/menu/items/{id}/image` |
| Orders | `GET /api/floor`; `GET /api/orders` (running), `GET /api/orders/history?date&q`, `GET /api/orders/{id}`; `POST /api/orders` (`Idempotency-Key` header); `POST /api/orders/{id}/items · kot · transfer · request-bill · discount · cancel · served`; `DELETE /api/orders/{id}/items/{itemId}?reason=` |
| Kitchen | `GET /api/kitchen/tickets?station=`, `POST /api/kitchen/tickets/{id}/{accept\|start\|ready\|serve\|recall}` |
| Billing | `POST /api/orders/{id}/bill · settle · refund`, `GET /api/orders/{id}/receipt`, `POST /api/orders/{id}/receipt/printed` |
| Reports | `GET /api/reports/day?date=`, `GET /api/reports/overview?allOutlets=`, `GET /api/reports/audit` |
| Live | WebSocket `/ws?token=&outlet=` pushes `orders`, `tables`, `kitchen` and `menu` topics; screens refetch, and also poll as a fallback |

Full request and response schemas: Swagger UI.

### Roles and permissions

| Role | Can, by default |
|---|---|
| Owner | everything |
| Manager | everything except restaurant setup |
| Cashier | take orders, see all orders, take payments |
| Waiter | take orders |
| Kitchen | operate the kitchen display |

Owners and managers can grant extra permissions per person:
- give discounts
- remove items the kitchen already has
- cancel orders sent to the kitchen
- move tables
- change a printed bill
- refunds
- payments
- order history
- reports
- menu editing

## Billing rules

- GST per dish, either added on top or included in the menu price (included prices are converted back to taxable value). Shown as CGST + SGST halves, or as a single line.
- Discount (percent or flat, needs a reason) is spread across lines before tax.
- Service charge applies to dine-in only, is a separate line, and is taxed at each line's GST rate.
- Optional rounding to the nearest rupee, with the round-off shown on the bill.
- Item name, price and tax are snapshotted on the order, so menu edits never change old bills.
- Paid orders are locked. Corrections go through refunds, which are audited.
- The same calculation is mirrored in the browser for live previews (`frontend/src/lib/bill.ts`); the server's figures are final.

## Tests

```bash
cd backend && ./mvnw test          # 7 tests, against restaurantos_test (wiped each run)
cd frontend && npm test            # bill preview
cd frontend && npm run build       # type-check + production build
```

Results at the time of writing:

**Backend: 7/7 pass.**
- `BillCalculatorTest` (4): GST split, percent discount with service charge and round-off, inclusive prices, flat discount over mixed rates.
- `Phase1FlowTest` (3) runs against real Postgres:
  - Waiter → kitchen → cashier → owner, end to end: 3 KOTs, CGST/SGST, invoice number, cash + UPI split with change, status history, dashboard, refund audited, paid order locked.
  - Retried order and payment requests are applied exactly once.
  - Role and outlet isolation: wrong role → 403; another restaurant → 403; deactivated user → 401; one open order per table → 409.

**Frontend: 2/2 pass.** Bill preview matches the server.

**Manual browser walkthrough of all four roles:**
- Waiter: sized dish with add-on and kitchen note → kitchen display.
- Kitchen: start cooking → ready.
- Cashier: invoice SRB-…, ₹1,019 including 5% GST and ₹0.50 round-off, cash ₹1,100 → ₹81 change.
- Owner: menu edit, sold-out switch, tables, staff, settings.

## Not built yet

**Phase 2:**
- Recipes and ingredient costing
- Inventory and stock counts
- Purchasing and suppliers
- Wastage

**Phase 3:**
- Profit per dish and food-cost %
- Staff attendance and shifts
- Customer profiles and loyalty

**Phase 4:**
- Offline mode (IndexedDB outbox plus service worker). Today the app shows an offline banner, and retried requests are safe, but nothing is queued while offline.
- Sales forecasting

**Smaller follow-ups:**
- Idempotency key on "add items to an order" (creating orders and taking payments already have it).
- Roles and permissions are an enum plus a per-user list; move them to tables if custom roles are needed.
- The login rate limiter is in memory (per instance); use Redis if running more than one instance.
- Item-wise split bills. Split by amount and "split equally" work today.
- The 15-minute "delayed" threshold on the kitchen display is fixed; make it an outlet setting.
- Card and UPI payments are recorded as the cashier confirms them; there is no payment-gateway or bank verification.
- Thermal printing goes through the browser's print dialog (80 mm layout); no direct ESC/POS.
- The frontend ships as one 1.1 MB bundle; split it per role screen.
