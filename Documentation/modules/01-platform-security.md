# Platform, Authentication & Security

## 1. Abstract
This module defines the shared runtime foundation used by Karobar's Express API: authentication integration, user identity mapping, business-tenant resolution, role enforcement, database transaction scoping, request validation, audit logging, error handling, health checks, and operational telemetry. It is a modular monolith, not a collection of independently deployed microservices.

**Source of truth:** `backend/Authentication_System/`, `backend/src/platform/`, `backend/src/app.js`, `backend/server.js`, `backend/src/modules/routes.js`, and `Database/`.

## 2. Architecture
- **HTTP entry:** `backend/server.js` starts the Express application created by `backend/src/app.js`.
- **Existing authentication:** the pre-existing authentication system issues/verifies HS256 JWTs. Its signup/login implementation remains in `backend/Authentication_System/`; the modular platform consumes its authenticated identity rather than replacing it.
- **Identity bridge:** tenancy resolves the JWT subject to `app_users.auth_subject` and provisions the application profile when required.
- **Tenant context:** tenant-scoped requests provide `X-Business-Id`. The server verifies an ACTIVE `business_memberships` row and derives `userId`, `businessId`, `membershipId`, `role`, optional `branchId`, timezone, currency, request ID, and correlation ID. A header is a selector, never proof of access.
- **Role checks:** `requireRole(...)` enforces module-level permissions after membership verification. OWNER, MANAGER, CASHIER, and STAFF are the core business roles; selected modules add stricter OWNER-only rules.
- **Database boundary:** repositories use `withTenant(ctx, fn)` / `withUser(userId, fn)`. Tenant operations run in a transaction, set transaction-local tenant/user context, and retain explicit `business_id` predicates. PostgreSQL RLS and tenant-aware foreign keys provide additional isolation.
- **Validation:** `platform/http/validate.js` provides typed body/query parsing, UUID parameter checks, and idempotency-key parsing. Unknown fields/parameters are rejected by the shared boundary.
- **Audit/errors/observability:** write operations record audit events in the same transaction where implemented; shared error helpers normalize HTTP failures; request/correlation IDs support log tracing.
- **Database privilege caveat:** API, worker and migrations intentionally use the configured RDS master login. That account can bypass RLS, so authorization and explicit tenant filters are mandatory—not optional defense in depth.
- **Health:** `/api/health` is liveness; `/api/health/ready` verifies database readiness.

## 3. API & Endpoints
All paths below are relative to the API base URL.

| Method | Endpoint | Access / purpose |
|---|---|---|
| POST | `/api/auth/signup` | Public account registration (existing auth module) |
| POST | `/api/auth/login` | Public login; returns the existing JWT contract |
| GET | `/api/auth/me` | Authenticated identity/profile |
| GET | `/api/health` | Liveness |
| GET | `/api/health/ready` | Readiness including database connectivity |
| GET | `/api/audit-logs` | Tenant OWNER/MANAGER; paginated audit history |

**Headers**
- `Authorization: Bearer <JWT>` is required on authenticated business APIs.
- `X-Business-Id: <business UUID>` is required on tenant-scoped APIs. The selected business must have an ACTIVE membership for the caller.
- `Idempotency-Key` is required/accepted on retriable transaction creation routes as specified by those route contracts.

**Response conventions:** resource APIs generally return `{ "data": ... }`; validation and domain failures use the shared error response. Exact fields are defined in each route's schema and source implementation; clients should not infer fields from this overview.

## 4. Validation & Security
- Validate JWT signature/claims before trusting the caller identity.
- Never trust `X-Business-Id`, role, branch, owner IDs, or user IDs supplied in a body without resolving them against authenticated membership records.
- Validate UUID route parameters, enums, bounded strings, email/URL/timezone formats, booleans, integer ranges, decimal strings, and query parameters at the HTTP boundary.
- Reject unknown body/query fields to catch client typos and prevent accidental mass assignment.
- Use parameterized SQL; do not interpolate user-controlled values into SQL identifiers or predicates.
- Preserve tenant predicates even when RLS is enabled because the configured master DB login may bypass RLS.
- Use transaction-local tenant context; do not use session-level tenant state that can leak across pooled connections.
- Keep JWT secrets, database credentials, AWS credentials, Gemini keys, and internal service tokens in private environment configuration. Never commit real `.env` files or private keys.
- Keep audit writes in the business transaction so a failed mutation does not leave a misleading audit record.

## 5. Testing & Verification
Existing backend tests are under `backend/test/`: `env.test.js`, `validate.test.js`, `api-validation.test.js`, `tenant-isolation.test.js`, `decimal.test.js`, `transactions.test.js`, and `dashboards.test.js`. Additional support-policy tests cover policy ingestion and PDF handling.

Run:
```bash
npm test -w backend
```
Database-backed isolation/transaction checks require configured test DB credentials and `RUN_DB_TESTS=1`; follow the exact command in the root README.

Critical scenarios:
1. Missing/invalid JWT is rejected; valid JWT maps to the correct application user.
2. Missing, malformed, inactive, or foreign `X-Business-Id` is rejected.
3. A user cannot read or mutate another tenant's rows, including with guessed UUIDs.
4. Role-restricted endpoints reject lower-privilege memberships.
5. Invalid and unknown body/query fields are rejected consistently.
6. Tenant context is reset between pooled connections/transactions.
7. Audit rows are committed atomically with successful writes and absent after rolled-back writes.
8. Readiness fails when the database is unavailable while liveness remains independent.
