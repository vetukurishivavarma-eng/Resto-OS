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
