# System overview

KarobarPulse is one Node.js modular monolith (Express 5, JavaScript) run as two processes from one image: the **API** (`backend/server.js`) and the **worker** (`backend/worker.js`). PostgreSQL on Amazon RDS (private) is the system of record; a `postgres-dev` container is used only for local development.

## Request path (tenant routes)

1. `requireAuth` (existing auth) verifies the HS256 JWT and sets `req.userId` (= `users.id`).
2. `platform/tenancy` maps it to `app_users.auth_subject`, provisioning a profile on first use.
3. `X-Business-Id` names the business; access is proven from an ACTIVE `business_memberships` row (role + optional branch). Otherwise 403.
4. `req.ctx = { userId, businessId, role, branchId, requestId, correlationId }`.
5. Repositories run in `withTenant(ctx, fn)`: one transaction that sets `app.business_id` / `app.user_id`, with explicit `business_id = $1` filters. RLS policies enforce the same rule as defence in depth.
6. Every write inserts an `audit_logs` row in the same transaction.

## Data rules

UUID keys; `NUMERIC(19,4)` money and `NUMERIC(18,3)` quantities travel as strings end to end; `TIMESTAMPTZ` instants. Tenant tables carry `business_id` and `UNIQUE (business_id, id)`; children reference parents with composite `(business_id, parent_id)` foreign keys, so a row can never point at another tenant's data. The application connects as the RDS master account, which has broad privileges and may bypass RLS. Application authorization and explicit tenant scoping are therefore mandatory; records are deactivated or archived rather than deleted.

## Roles (Phase 02)

| Action | OWNER | MANAGER | CASHIER | STAFF |
|---|---|---|---|---|
| Read master data | ✓ | ✓ | ✓ | ✓ |
| Products, categories, units, stock locations, suppliers | ✓ | ✓ | | |
| Customers | ✓ | ✓ | ✓ | |
| Create branch, members, business profile/settings | ✓ | | | |
| Update branch | ✓ | ✓ (own branch if restricted) | | |
| View members, audit log | ✓ | ✓ | | |

A membership with `branch_id` set is branch-restricted: branch and stock-location reads/writes are limited to that branch.
