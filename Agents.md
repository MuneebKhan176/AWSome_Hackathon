# Agent rules

## Stable rules
- Read order for a new chat: `Claude.md` → this file → `docs/progress/PHASE_STATUS.md` → current `docs/phases/PHASE-NN.md` → only the paths it names. Real paths: `docs/architecture/REPOSITORY_MAP.md`.
- Stack (ADR-002): Express 5, CommonJS JavaScript, `pg`, numbered SQL in `Database/`. Do not introduce TypeScript/Prisma without a new ADR.
- Do not modify `backend/Authentication_System/` or the frontend auth flow. `app_users.auth_subject` = JWT `sub` = `users.id`.
- One modular monolith, two processes: `backend/server.js` (API) and `backend/worker.js` (worker). AWS handles files (S3), email queue (SQS + DLQ -> Lambda -> SES), and monitoring (CloudWatch).
- Tenancy: every tenant table has `business_id` + `UNIQUE (business_id, id)`; children use composite `(business_id, x_id)` FKs. Every tenant query runs in `withTenant(req.ctx, ...)` **and** filters `business_id` explicitly. Never trust a client-supplied business id without the membership check in `platform/tenancy`.
- New tables: enable RLS with a `tenant_isolation` policy. The application connects using the single RDS master account; do not create or reference a separate application database role. Keep explicit tenant filters and membership checks in every API query.
- Migrations: new numbered file per change; never edit an applied file (checksum enforced). The API, worker and migrator all use the same RDS master username/password from `backend/.env`. Do not create a second PostgreSQL login role.
- Money `NUMERIC(19,4)`, quantities `NUMERIC(18,3)`, passed as strings; never JS float arithmetic for accounting (use `backend/src/platform/math/decimal.js`). Instants `TIMESTAMPTZ`; business day in the business time zone (default `Asia/Karachi`).
- Every write inserts an `audit_logs` row in the same transaction (`platform/audit`).
- Validate all input at the boundary (`platform/http/validate.js`: `parseBody`, `parseQuery`, `parseIdempotencyKey`); reject unknown body fields and unknown query parameters; parameterised SQL only; column names only from code.
- Errors keep the `{ error }` response shape (plus `code`, `requestId`).
- Never commit `.env`, AWS credentials, database passwords or private keys. Hackathon data must be clearly labelled SAMPLE; a person approves risky actions.

## Reduced MVP Schema Constraints (ADR-003, Phases 03–10)
- **14 SQL tables total**: preserve the 13 Phase 02 tables + 1 combined `business_transactions` table (`Database/008_business_transactions.sql`).
- Do **not** create `order_items`, `expenses`, `payments`, `payment_allocations`, `inventory_movements`, `outbox_events`, `notifications`, `file_assets`, `idempotency_records`, `leads`, `CRM`, `staff`, `shifts`, `journals`, or `chart` tables.
- Only one additive column is permitted on existing tables in Phase 04: `products.current_stock`. Phase 06 adds `products.image_s3_key` and wallet payment proof/approval columns on `business_transactions` (`Database/010_phase6_s3_and_wallet_payments.sql`). Store `payment_accounts`, `payment_focal_user_ids`, and public profile metadata inside `business_settings.preferences`; keep **14 SQL tables total**; use `audit_logs` for audit trails only.
- Retriable POSTs (`POST /api/orders`, `POST /api/expenses`) accept `Idempotency-Key`; same key + different request hash → `409 Conflict`.
- Posted transactions are corrected with explicit actions (`/complete`, `/payment`, `/approve-payment`, `/reject-payment`, `/resubmit-payment`, `/mark-paid`, `/cancel` with `reason`), never silent `PATCH` edits.
- Phase 04 adds `products.current_stock` decrement/restock inside the order transaction (`SELECT ... FOR UPDATE`, no negative stock unless `business_settings.allow_negative_stock`, cancellation restores stock once via `stock_restored`). Digital/wallet orders (`MOBILE_WALLET`, `BANK_TRANSFER`, `CARD`) require a store `payment_account_id` + S3 `payment_proof_s3_key` screenshot and stay `PENDING`/`UNPAID` (`PENDING_APPROVAL`) until approved by `OWNER` or a designated focal person.
