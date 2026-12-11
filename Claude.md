# Claude handoff

Read `Agents.md` (rules), then `docs/progress/PHASE_STATUS.md`. Do not scan the whole repo.

- **Last done:** Phases 01-05 code complete under the Reduced MVP Architecture (ADR-003).
  - Phase 01-02: API/worker split, env validation, health, tracked migrations (`001`–`007`), 13 tenant/master-data tables, demo seed, tenant-isolation test.
  - Phase 01-03 Validation Hardening: `parseQuery` strict query validation, `t.array`/`t.timestamptz`/`t.url`/`gtZero`/`parseIdempotencyKey`, active branch/category/unit checks, default stock-location guard, strict phone regex, `business_settings.preferences` public profile validation, `env.js` pool/currency/timezone/CORS/operations checks.
  - Phase 03 (Orders + Expenses): `Database/008_business_transactions.sql` (14th and final SQL table), BigInt fixed-point decimal math (`backend/src/platform/math/decimal.js`), `backend/src/modules/transactions/` (`SALE` orders & `EXPENSE` records, JSONB item/customer snapshots, cost tracking + `has_incomplete_cost`, `Idempotency-Key` replay & 409 conflict detection, explicit action endpoints, branch & role guards, audit logs) + Phase 03 React UI.
  - Phase 04 (Simple Stock): `Database/009_products_current_stock.sql` (additive `products.current_stock`), BigInt `addQty`/`subQty`, `POST /api/catalog/products/:id/adjust-stock` (`ADD`/`SUBTRACT`/`SET` with unit precision & `allow_negative_stock`), `?low_stock=true` filter, atomic stock deduction inside `createOrder` (409 on oversell unless `allow_negative_stock`), once-only stock restoration on `cancelOrder` (`stock_restored = true`), and Phase 04 UI.
  - Phase 05 (Three Dashboards): `backend/src/modules/dashboards/` (`GET /api/dashboards/{spendings,orders,earnings}`) querying `business_transactions` and `products` with `Asia/Karachi` business-day boundaries, previous-period comparison, incomplete-cost warning (`is_incomplete`, `products_missing_cost_count`), and interactive SVG charts (`DashboardCharts.jsx`, `DashboardsPage.jsx`) with click-through to source transactions.
- **Open checks:** run local Compose stack once (Phase 01); run `Database/migrate.js` on RDS and confirm backups ≥ 7 days + Public access No (Phase 02); run `RUN_DB_TESTS=1` integration tests (`tenant-isolation.test.js`, `transactions.test.js`, `dashboards.test.js`) against PostgreSQL (Phases 03-05).
- **Next phase:** 06 — Business directory + QR (public opt-in business directory using `businesses` + `business_settings.preferences`, `/business/{publicSlug}`, `/track/{randomToken}`).
- **Affected directories for Phase 06:** `backend/src/modules/`, `frontend/src/`, `backend/test/`.
- **Migrations in repo:** `001`, `002`, `004`, `005`, `007`, `008`, `009` (`schema_migrations` tracks them).
- **Env checkpoint:** `env-checkpoints/phase-03.env.example` (adds `ORDERS_IDEMPOTENCY_REQUIRED`, `IDEMPOTENCY_TTL_HOURS`, `OPERATIONS_DEFAULT_BRANCH_REQUIRED`, `INVENTORY_ALLOW_NEGATIVE_DEFAULT`).
- **Database access decision:** API, worker and migrations all use the RDS master account from `backend/.env`. Do not add a second database login role or IAM DB authentication. Keep `hackathon_instance_jey_pair.pem` out of git and shared zips.
