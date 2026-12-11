# Agent rules

## Stable rules
- Read order for a new chat: `Claude.md` → this file → `docs/progress/PHASE_STATUS.md` → current `docs/phases/PHASE-NN.md` → only the paths it names. Real paths: `docs/architecture/REPOSITORY_MAP.md`.
- Stack (ADR-002): Express 5, CommonJS JavaScript, `pg`, numbered SQL in `Database/`. Do not introduce TypeScript/Prisma without a new ADR.
- Do not modify `backend/Authentication_System/` or the frontend auth flow. `app_users.auth_subject` = JWT `sub` = `users.id`.
- One modular monolith, two processes: `backend/server.js` (API) and `backend/worker.js` (worker).
- Tenancy: every tenant table has `business_id` + `UNIQUE (business_id, id)`; children use composite `(business_id, x_id)` FKs. Every tenant query runs in `withTenant(req.ctx, ...)` **and** filters `business_id` explicitly. Never trust a client-supplied business id without the membership check in `platform/tenancy`.
- New tables: enable RLS with a `tenant_isolation` policy. The application connects using the single RDS master account; do not create or reference a separate application database role. Keep explicit tenant filters and membership checks in every API query.
- Migrations: new numbered file per change; never edit an applied file (checksum enforced). The API, worker and migrator all use the same RDS master username/password from `backend/.env`. Do not create a second PostgreSQL login role.
- Money `NUMERIC(19,4)`, quantities `NUMERIC(18,3)`, passed as strings; never JS float arithmetic for accounting. Instants `TIMESTAMPTZ`; business day in the business time zone (default Asia/Karachi).
- Every write inserts an `audit_logs` row in the same transaction (`platform/audit`).
- Validate all input at the boundary (`platform/http/validate.js`); reject unknown fields; parameterised SQL only; column names only from code.
- Errors keep the `{ error }` response shape (plus `code`, `requestId`).
- Never commit `.env`, AWS credentials, database passwords or private keys. Hackathon data must be clearly labelled SAMPLE; a person approves risky actions.

## Current Phase Constraints (Phase 03 — orders, purchasing, receiving, inventory)
- Only these 11 tables: orders, order_items, purchase_orders, purchase_order_items, goods_receipts, goods_receipt_items, inventory_movements, inventory_balances, sales_returns, sales_return_items, idempotency_records → `Database/007_*.sql` onward.
- Purchase order never changes stock; posted goods receipt does. Inventory movements are append-only; correct with reversal/adjustment.
- Lock balances (`SELECT ... FOR UPDATE` or guarded UPDATE); no negative stock unless `business_settings.allow_negative_stock`.
- Retriable POSTs accept `Idempotency-Key`; same key + different request hash → 409.
- Do not build payments, journals or finance tables (Phase 04). Leave hook points only.
