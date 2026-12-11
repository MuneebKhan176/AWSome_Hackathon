# Phase 03 — Orders, Expenses (`business_transactions`) & Validation Hardening

Status: CODE COMPLETE · DB migration & DB integration test run pending

Follows the **Reduced System Architecture & Data Blueprint** and **Reduced MVP Implementation Roadmap** (ADR-003): 13 existing Phase 02 tables preserved + 1 new combined `business_transactions` table = **14 SQL tables total**.

## Database (`Database/008_business_transactions.sql`)
- Adds the 14th and final SQL table `business_transactions` with:
  - Tenant isolation: `business_id`, `UNIQUE (business_id, id)`, `UNIQUE (business_id, reference_no)`, composite FKs to `business_branches(business_id, id)` and `customers(business_id, id)`, RLS `tenant_isolation` policy, and `updated_at` trigger.
  - `SALE` invariants: `jsonb_array_length(items) >= 1`, `category IS NULL`, `receipt_s3_key IS NULL`, `discount <= subtotal`, `amount = subtotal - discount`, `payment_method IS NOT NULL`, `transaction_status IN ('PENDING', 'COMPLETED', 'CANCELLED')`, `payment_status IN ('UNPAID', 'PARTIAL', 'PAID', 'REFUNDED')`.
  - `EXPENSE` invariants: `items = '[]'`, `customer_*` fields NULL, `subtotal = 0`, `discount = 0`, `cost_total = 0`, `has_incomplete_cost = false`, `amount > 0`, fixed `category` check (`RENT`, `UTILITIES`, `SALARIES`, `SUPPLIES`, `TRANSPORT`, `MARKETING`, `MAINTENANCE`, `TAXES_FEES`, `OTHER`), non-empty `description`, `transaction_status IN ('RECORDED', 'CANCELLED')`, `payment_status IN ('UNPAID', 'PAID')`.
  - Cancellation invariant: `CANCELLED` requires `cancelled_at`, `cancelled_by`, and non-empty `cancellation_reason`; non-cancelled rows keep them NULL.
  - Partial unique indexes: `(business_id, idempotency_key) WHERE idempotency_key IS NOT NULL` and `(public_tracking_token) WHERE public_tracking_token IS NOT NULL`.
  - Timezone-aware indexes on `(business_id, type, occurred_at DESC)` and `(business_id, branch_id, type, occurred_at DESC)`.
- Deferred to Phase 04: `products.current_stock` additive column and stock decrement/restoration.

## Backend Code Added / Updated
- `backend/src/platform/math/decimal.js` — Exact `BigInt` fixed-point decimal math (`NUMERIC(19,4)` money, `NUMERIC(18,3)` quantity, half-up rounding, unit decimal precision check, overflow protection). Zero JS float arithmetic.
- `backend/src/modules/transactions/`:
  - `constants.js` — `TRANSACTION_TYPES`, `PAYMENT_METHODS`, `SALE_STATUSES`, `SALE_PAYMENT_STATUSES`, fixed `EXPENSE_CATEGORIES`, `EXPENSE_STATUSES`, `EXPENSE_PAYMENT_STATUSES`.
  - `service.js` — Transactional order creation (locks products `FOR UPDATE`, validates unit `decimal_places`, snapshots line items + prices + cost prices + `has_incomplete_cost` + customer snapshot, computes `subtotal`/`discount`/`amount`/`cost_total` in `BigInt`), expense creation, `Idempotency-Key` + `request_hash` replay/409 handling (with `SAVEPOINT` race safety), explicit status transitions, branch & role enforcement, and `audit_logs` writes in the same transaction.
  - `orders.js`, `expenses.js`, `transactions.js` — Mounted in `backend/src/modules/routes.js`.

## Frontend Code Added / Updated
- `frontend/src/api.js` — Added custom `headers` passthrough so `Idempotency-Key` is sent on retriable order/expense creation.
- `frontend/src/txUtils.js` — Shared Phase 03 constants, currency/date formatters, idempotency key helper, and status badge styles.
- `frontend/src/TransactionDetailModal.jsx` — Unified detail modal for `SALE` orders (line items, cost snapshots, incomplete-cost badge, customer snapshot, cancellation reason) and `EXPENSE` records.
- `frontend/src/OrdersPage.jsx` — Orders management view with status chips, search/date/branch/payment filters, multi-line order builder (product/unit/decimal-precision hints, saved or walk-in customer, live preview), and explicit Complete / Payment / Cancel modals.
- `frontend/src/ExpensesPage.jsx` — Manager/Owner-only expense tracker with fixed category filters, summary cards, record modal, and Mark Paid / Cancel actions.
- `frontend/src/TransactionsPage.jsx` — Unified `business_transactions` ledger view with type, status, branch, date-range, and search filters.
- `frontend/src/Dashboard.jsx` — Added Operations navigation (`Orders`, `Expenses`, `Transactions`), live Phase 03 Overview summary + quick-action buttons, searchable lookup dropdowns for categories/units/branches, `business_settings.preferences` public discovery form, and `action_key` audit log display fix. Auth flow (`Auth.jsx`, `main.jsx`) remains untouched.

## Validation Hardening (Phases 01–03)
- **Phase 01 (`backend/src/config/env.js`, `backend/src/platform/http/errors.js`)**:
  - Added startup validation for `DB_PORT`, `DB_POOL_MIN <= DB_POOL_MAX`, `DB_CONNECTION_TIMEOUT_MS`, `DB_SSL`, `DEFAULT_CURRENCY` (`^[A-Z]{3}$`), `DEFAULT_BUSINESS_TIMEZONE` (IANA timezone), `CORS_ALLOWED_ORIGINS` (valid http/https origin URLs), and Phase 03 flags (`ORDERS_IDEMPOTENCY_REQUIRED`, `IDEMPOTENCY_TTL_HOURS`, `OPERATIONS_DEFAULT_BRANCH_REQUIRED`, `INVENTORY_ALLOW_NEGATIVE_DEFAULT`).
  - `errors.js` maps `entity.too.large` to `413 PAYLOAD_TOO_LARGE` and PG `22021`/`22001` (null byte / string truncation) to `400 BAD_REQUEST`.
- **Platform boundary validator (`backend/src/platform/http/validate.js`, `resource.js`, `audit/routes.js`)**:
  - Rejects null bytes (`\u0000`) in text fields, normalizes negative zero on non-negative decimals, adds `gtZero`, `t.url`, `t.date`, `t.timestamptz` (with real calendar validation), `t.array` (with per-item schema & unknown-key rejection), `parseQuery` (rejects unknown query params, array query params, invalid `include_inactive`), strict `parsePaging`, and `parseIdempotencyKey`.
- **Phase 02 modules**:
  - `businesses/routes.js`: `branch_name` min length 2; validates public-profile & QR metadata fields inside `business_settings.preferences`.
  - `businesses/branches.js`: forbids creating an `INACTIVE` primary branch.
  - `businesses/memberships.js`: validates `branch_id` exists and is `ACTIVE` before assigning/updating members.
  - `catalog/categories.js`: validates `parent_id` exists and is `is_active = true` on create/update; rejects self-parent and loops.
  - `catalog/products.js`: validates `unit_id` and `category_id` exist and are `is_active = true` on create/update; adds `requireRole` + pagination metadata to `GET /:id/price-history`.
  - `catalog/stock-locations.js`: validates `branch_id` is `ACTIVE`, forbids creating inactive default location, prevents clearing/deactivating the default stock location without replacing it first.
  - `parties/customers.js` & `suppliers.js`: enforces at least 5 digits in phone numbers (`^(?=(?:.*\d){5,})[+0-9 ()-]{5,32}$`) and validates `customers.preferred_language` format.

## API (Phase 03 — requires `Authorization: Bearer` + `X-Business-Id`)

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/api/orders` | All roles (branch-scoped) | Filters: `branch_id`, `customer_id`, `status`, `payment_status`, `from`, `to`, `q`, `limit`, `offset` |
| GET | `/api/orders/:id` | All roles (branch-scoped) | Single `SALE` transaction |
| POST | `/api/orders` | OWNER, MANAGER, CASHIER | Accepts `Idempotency-Key`; locks products, checks unit decimal precision, snapshots items & customer |
| POST | `/api/orders/:id/complete` | OWNER, MANAGER, CASHIER | Explicit `PENDING` -> `COMPLETED` transition |
| POST | `/api/orders/:id/payment` | OWNER, MANAGER, CASHIER | Explicit payment status/method update |
| POST | `/api/orders/:id/cancel` | OWNER, MANAGER (any); CASHIER (`PENDING` only) | Requires `reason` (`2..240` chars) |
| GET | `/api/expenses/categories` | OWNER, MANAGER | Fixed list of 9 expense categories |
| GET | `/api/expenses` | OWNER, MANAGER (branch-scoped) | Filters: `branch_id`, `category`, `status`, `payment_status`, `from`, `to`, `q`, `limit`, `offset` |
| GET | `/api/expenses/:id` | OWNER, MANAGER (branch-scoped) | Single `EXPENSE` transaction |
| POST | `/api/expenses` | OWNER, MANAGER | Accepts `Idempotency-Key`; requires `category`, `description`, `amount > 0` |
| POST | `/api/expenses/:id/mark-paid` | OWNER, MANAGER | Explicit `UNPAID` -> `PAID` transition |
| POST | `/api/expenses/:id/cancel` | OWNER, MANAGER | Requires `reason` (`2..240` chars) |
| GET | `/api/transactions` | All roles (`CASHIER`/`STAFF` see `SALE` only) | Unified query across `business_transactions` |
| GET | `/api/transactions/:id` | All roles (`EXPENSE` requires `OWNER`/`MANAGER`) | Single row lookup |

## Exit criteria
- [x] `Database/008_business_transactions.sql` created with strict SALE/EXPENSE constraints, composite FKs, idempotency unique index, tracking token unique index, and RLS
- [x] Exact `BigInt` fixed-point decimal math (`decimal.js`) with zero float arithmetic for money/quantities
- [x] Phase 01–03 boundary validation hardened and covered by unit + mocked API tests (`npm test -w backend`)
- [ ] Run `node Database/migrate.js` on local/RDS PostgreSQL to apply `008_business_transactions.sql`
- [ ] Run `RUN_DB_TESTS=1` for `test/tenant-isolation.test.js` and `test/transactions.test.js` against migrated PostgreSQL
