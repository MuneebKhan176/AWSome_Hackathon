# Phase 04 — Simple Stock (`products.current_stock`)

Status: CODE COMPLETE · DB migration & DB integration test run pending

Follows the **Reduced System Architecture & Data Blueprint** and **Reduced MVP Implementation Roadmap** (ADR-003): adds only `products.current_stock` (`Database/009_products_current_stock.sql`). No `inventory_movements` or `inventory_balances` tables are added; total SQL table count remains 14.

## Database (`Database/009_products_current_stock.sql`)
- Additive column on existing `products` table: `current_stock numeric(18,3) NOT NULL DEFAULT 0`.
- Partial index `products_low_stock_idx` on `(business_id, is_active, track_inventory) WHERE is_active = true AND track_inventory = true`.

## Backend Code & Validation
- `backend/src/platform/math/decimal.js`:
  - Added `addQty(a, b)` and `subQty(a, b)` using exact `BigInt` fixed-point math (`QTY_SCALE = 3`, `NUMERIC(18,3)` overflow protection).
- `backend/src/modules/catalog/products.js` & `backend/src/platform/http/resource.js`:
  - Added `current_stock` as `createOnly` on `POST /api/catalog/products` (rejected on `PATCH /api/catalog/products/:id` so concurrent sales are never clobbered by stale edits).
  - Enforced `units_of_measure.decimal_places` precision on `current_stock`, `low_stock_threshold`, and `reorder_quantity` on both create and update.
  - Added `?low_stock=true|false` and `?track_inventory=true|false` validated query filters.
  - Added `POST /api/catalog/products/:id/adjust-stock` (`OWNER`, `MANAGER` only): validates `adjustment_type` (`ADD | SUBTRACT | SET`), `quantity`, and `reason` (`2..240` chars), locks the product `FOR UPDATE`, validates unit decimal precision and `track_inventory = true`, enforces `business_settings.allow_negative_stock` (returning `409 Conflict` when insufficient), updates `current_stock` using `BigInt`, and inserts an `audit_logs` row (`product.stock_adjusted`).
- `backend/src/modules/transactions/service.js`:
  - `createOrder` (`POST /api/orders`): locks `products` deterministically (`ORDER BY p.id FOR UPDATE OF p`), checks `business_settings.allow_negative_stock`, rejects overselling with `409 Conflict`, records `stock_tracked` inside each JSONB item snapshot, and atomically decrements `products.current_stock` inside the same PostgreSQL transaction (only when `!replayed` on idempotency).
  - `cancelOrder` (`POST /api/orders/:id/cancel`): locks `business_transactions` and referenced `products` (`ORDER BY id FOR UPDATE`), restores quantities once using `stock_restored = true` for all items with `stock_tracked === true`, and logs `audit_logs`.
- `backend/src/seeds/demo-business.js`: seeds sample products with `current_stock = 50`.

## Frontend Code
- `frontend/src/Dashboard.jsx`:
  - Products table displays live stock status (`In stock`, `Low stock`, `Out of stock`, `Not tracked`), adds a **Low stock only** filter, includes `Opening stock` on Add Product (hidden on Edit Product), and adds an **Adjust stock** modal (`ADD / SUBTRACT / SET`, unit decimal step, live new-stock preview, required reason).
  - Overview page adds a clickable **Low stock alerts** stat card and updates the badge to **Phase 04**.
- `frontend/src/OrdersPage.jsx`:
  - Product picker displays live `Stock: <qty>` per product, shows inline overselling warnings when `allow_negative_stock` is disabled, refreshes product stock after order creation or cancellation, and notes stock restoration in the cancel modal.
- `frontend/src/TransactionDetailModal.jsx`:
  - Displays a `Stock restored` badge and notice on cancelled orders where `stock_restored = true`.

## Exit criteria
- [x] `Database/009_products_current_stock.sql` adds only `products.current_stock` (14 tables total)
- [x] Atomic stock deduction inside `createOrder` with overselling blocked (`409`) by default
- [x] Cancellation restores stock once (`stock_restored`)
- [x] Explicit `POST /api/catalog/products/:id/adjust-stock` with unit precision & `allow_negative_stock` validation
- [x] Frontend stock management, low-stock filter, and live order stock checks match theme
- [ ] Run `node Database/migrate.js` on local/RDS PostgreSQL to apply `008` and `009`
- [ ] Run `RUN_DB_TESTS=1` for `test/tenant-isolation.test.js` and `test/transactions.test.js` against migrated PostgreSQL
