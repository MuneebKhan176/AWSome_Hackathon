# Agent rules

## Stable rules
- Read order for a new chat: `Claude.md` → this file → `docs/progress/PHASE_STATUS.md` → current `docs/phases/PHASE-NN.md` → only the paths it names. Real paths: `docs/architecture/REPOSITORY_MAP.md`.
- Stack (ADR-002): Express 5, CommonJS JavaScript, `pg`, numbered SQL in `Database/`. Do not introduce TypeScript/Prisma without a new ADR.
- Do not modify `backend/Authentication_System/` or the frontend auth flow. `app_users.auth_subject` = JWT `sub` = `users.id`.
- One modular monolith for the core API and worker (`backend/server.js`, `backend/worker.js`), plus an isolated Node.js `support-agent` container. The API must never depend on the support-agent being healthy. AWS handles files (S3), email queue (SQS + DLQ -> Lambda -> SES), and monitoring (CloudWatch).
- Tenancy: every tenant table has `business_id` + `UNIQUE (business_id, id)`; children use composite `(business_id, x_id)` FKs. Every tenant query runs in `withTenant(req.ctx, ...)` **and** filters `business_id` explicitly. Never trust a client-supplied business id without the membership check in `platform/tenancy`.
- New tenant tables: enable RLS and explicit tenant policies. Support-specific tables use customer/business ownership policies; organization policy chunks must be restricted to `app_current_business_id()`. The API keeps using the RDS master account, but the isolated support-agent uses only `karobar_support_reader`.
- Migrations: new numbered file per change; never edit an applied file (checksum enforced). API, worker and migrator use the RDS master credentials in `backend/.env`. The support-agent is the deliberate exception: `db-support-user-init` creates `karobar_support_reader` with NOLOGIN then sets a dedicated password from `SUPPORT_DB_PASSWORD`; the agent receives only that login plus `SUPPORT_AGENT_INTERNAL_TOKEN`.
- Money `NUMERIC(19,4)`, quantities `NUMERIC(18,3)`, passed as strings; never JS float arithmetic for accounting (use `backend/src/platform/math/decimal.js`). Instants `TIMESTAMPTZ`; business day in the business time zone (default `Asia/Karachi`).
- Every write inserts an `audit_logs` row in the same transaction (`platform/audit`).
- Validate all input at the boundary (`platform/http/validate.js`: `parseBody`, `parseQuery`, `parseIdempotencyKey`); reject unknown body fields and unknown query parameters; parameterised SQL only; column names only from code.
- Errors keep the `{ error }` response shape (plus `code`, `requestId`).
- Never commit `.env`, AWS credentials, database passwords or private keys. Hackathon data must be clearly labelled SAMPLE; a person approves risky actions.

## Reduced MVP Schema Constraints (ADR-003, Phases 03–10)
- Preserve the 14-table Reduced MVP accounting core (13 Phase 02 tables + `business_transactions`). Add module-specific tables only when required by a feature; customer support adds FAQ/RAG, support messages/conversations and business policy tables without creating order/payment/inventory ledgers.
- Do **not** create `order_items`, `expenses`, `payments`, `payment_allocations`, `inventory_movements`, `outbox_events`, `notifications`, `file_assets`, `idempotency_records`, `leads`, `CRM`, `staff`, `shifts`, `journals`, or `chart` tables.
- Only the documented additive columns are permitted on the accounting core. Store `payment_accounts`, `payment_focal_user_ids`, and public profile metadata inside `business_settings.preferences`; use `audit_logs` for audit trails only. Support-specific knowledge is kept separate from financial ledgers.
- Retriable POSTs (`POST /api/orders`, `POST /api/expenses`) accept `Idempotency-Key`; same key + different request hash → `409 Conflict`.
- Posted transactions are corrected with explicit actions (`/complete`, `/payment`, `/approve-payment`, `/reject-payment`, `/resubmit-payment`, `/mark-paid`, `/cancel` with `reason`), never silent `PATCH` edits.
- Phase 04 adds `products.current_stock` decrement/restock inside the order transaction (`SELECT ... FOR UPDATE`, no negative stock unless `business_settings.allow_negative_stock`, cancellation restores stock once via `stock_restored`). Digital/wallet orders (`MOBILE_WALLET`, `BANK_TRANSFER`, `CARD`) require a store `payment_account_id` + S3 `payment_proof_s3_key` screenshot and stay `PENDING`/`UNPAID` (`PENDING_APPROVAL`) until approved by `OWNER` or a designated focal person.
