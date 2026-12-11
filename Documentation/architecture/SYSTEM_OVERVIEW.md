# System overview

KarobarPulse is one Node.js modular monolith (Express 5, CommonJS JavaScript) run as two processes from one image: the **API** (`backend/server.js`) and the **worker** (`backend/worker.js`). PostgreSQL on standard Amazon RDS (private) is the system of record; a `postgres-dev` container is used only for local development. AWS handles files (private S3), async email delivery (SQS + DLQ -> Lambda -> SES), and monitoring (CloudWatch).

## Request path (tenant routes)

1. `requireAuth` (existing auth) verifies the HS256 JWT and sets `req.userId` (= `users.id`).
2. `platform/tenancy` maps it to `app_users.auth_subject`, provisioning a profile on first use.
3. `X-Business-Id` names the business; access is proven from an ACTIVE `business_memberships` row (role + optional branch). Otherwise 403.
4. `req.ctx = { userId, businessId, membershipId, role, branchId, timezone, currency, requestId, correlationId }`.
5. `platform/http/validate.js` enforces boundary validation (`parseBody`, `parseQuery`, `parseIdempotencyKey`), rejecting unknown body fields, unknown query parameters, and invalid formats.
6. Repositories run in `withTenant(ctx, fn)`: one transaction that sets `app.business_id` / `app.user_id`, with explicit `business_id = $1` filters. RLS policies enforce the same rule as defence in depth.
7. Every write inserts an `audit_logs` row in the same transaction.

## Data rules (14-table Reduced MVP Schema, ADR-003)

- UUID keys; `NUMERIC(19,4)` money and `NUMERIC(18,3)` quantities travel as strings end to end; `BigInt` fixed-point math (`platform/math/decimal.js`) is used instead of JS floats.
- `TIMESTAMPTZ` instants; business-day boundaries use the business time zone (default `Asia/Karachi`).
- Tenant tables carry `business_id` and `UNIQUE (business_id, id)`; children reference parents with composite `(business_id, parent_id)` foreign keys, so a row can never point at another tenant's data.
- Phase 02 provides 13 tables; Phase 03 adds 1 combined `business_transactions` table (`SALE` orders and `EXPENSE` records) = **14 SQL tables total**; Phase 04 adds `products.current_stock` with atomic order stock deduction and once-only cancellation restoration (`stock_restored`); Phase 06 adds `products.image_s3_key` and wallet payment proof/approval columns on `business_transactions` while storing store wallets (`payment_accounts`) and focal approvers (`payment_focal_user_ids`) in `business_settings.preferences`.
- Posted transactions are corrected via explicit action endpoints (`/complete`, `/payment`, `/approve-payment`, `/reject-payment`, `/resubmit-payment`, `/mark-paid`, `/cancel` with `reason`), never silent edits.
- The application connects as the RDS master account, which has broad privileges and may bypass RLS. Application authorization and explicit tenant scoping are therefore mandatory; records are deactivated or cancelled rather than deleted.

## Roles (Phases 02–04)

| Action | OWNER | MANAGER | CASHIER | STAFF |
|---|---|---|---|---|
| Read master data | ✓ | ✓ | ✓ | ✓ |
| Products, categories, units, stock locations, suppliers, `adjust-stock` | ✓ | ✓ | | |
| Customers | ✓ | ✓ | ✓ | |
| Create branch, members, business profile/settings | ✓ | | | |
| Update branch | ✓ | ✓ (own branch if restricted) | | |
| View members, audit log | ✓ | ✓ | | |
| Read `SALE` orders (`GET /orders`, `GET /transactions`) | ✓ | ✓ | ✓ (own branch if restricted) | ✓ (own branch if restricted) |
| Create / complete / update payment on `SALE` orders | ✓ | ✓ | ✓ (own branch if restricted) | |
| Cancel `PENDING` `SALE` order | ✓ | ✓ | ✓ (own branch if restricted) | |
| Cancel `COMPLETED` `SALE` order | ✓ | ✓ | | |
| Read / create / mark-paid / cancel `EXPENSE` | ✓ | ✓ (own branch if restricted) | | |
| View Orders dashboard (`GET /dashboards/orders`) | ✓ | ✓ (own branch if restricted) | ✓ (own branch if restricted) | ✓ (own branch if restricted) |
| View Spendings & Earnings dashboards | ✓ | ✓ (own branch if restricted) | | |
| Configure store wallet accounts & focal persons | ✓ | | | |
| Approve / reject digital wallet payment proofs | ✓ | Focal only | Focal only | Focal only |
| View Wallets analytics (`GET /dashboards/wallets`) | ✓ | ✓ | Focal only | Focal only |

A membership with `branch_id` set is branch-restricted: branch, stock-location, and transaction reads/writes are limited to that branch.
