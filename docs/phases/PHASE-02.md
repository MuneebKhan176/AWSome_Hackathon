# Phase 02 — Tenant foundation, RDS and master data

Status: CODE COMPLETE · RDS migration + console checks pending; master-only database connection

## Tables (13)
Core/tenancy: `businesses`, `business_branches`, `app_users`, `business_memberships`, `business_settings`, `audit_logs`.
Catalogue/parties: `product_categories`, `units_of_measure`, `products`, `product_price_history`, `stock_locations`, `suppliers`, `customers`.
Plus infrastructure table `schema_migrations` (migration tracking, not a business table).

## Migrations
- `Database/004_tenant_core.sql` — core tables, `app_set_updated_at()`, `app_current_business_id()`, `app_current_user_id()`
- `Database/005_catalog_parties.sql` — catalogue and party tables, composite tenant FKs, partial unique indexes
- `Database/007_master_only_access.sql` — tenant RLS policies and cleanup of the obsolete database login
- `Database/migrate.js` — now tracked (checksums, once per file, transaction per file, advisory lock)

## Code
- `backend/src/platform/tenancy` — auth subject → `app_users`, membership/role/branch check, `requireRole`
- `backend/src/platform/http/{validate,resource}.js` — boundary validation and tenant-scoped CRUD builder
- `backend/src/platform/audit` — `writeAudit()` + `GET /api/audit-logs`
- `backend/src/modules/businesses/{routes,bootstrap,branches,memberships}.js`
- `backend/src/modules/catalog/{categories,units,products,stock-locations}.js`
- `backend/src/modules/parties/{customers,suppliers}.js`
- `backend/src/seeds/demo-business.js` — labelled SAMPLE data, runs with the configured database account
- `backend/test/tenant-isolation.test.js`

## API (all JSON; tenant routes need `Authorization: Bearer` + `X-Business-Id`)
| Method | Path | Who |
|---|---|---|
| GET / POST | `/api/businesses` | any signed-in user (list mine / create; creator becomes OWNER) |
| GET / PATCH | `/api/business` | member / OWNER |
| GET / PATCH | `/api/business/settings` | member / OWNER |
| GET, POST, GET :id, PATCH :id | `/api/business/branches` | read all; create OWNER; update OWNER, MANAGER |
| GET, POST, PATCH :id | `/api/business/members` | OWNER, MANAGER read; OWNER writes (by email of a signed-up user) |
| GET | `/api/audit-logs?entity_type=&entity_id=` | OWNER, MANAGER |
| GET, POST, GET :id, PATCH :id | `/api/catalog/{categories,units,products,stock-locations}` | read all; write OWNER, MANAGER |
| GET | `/api/catalog/products/:id/price-history` | member |
| GET, POST, GET :id, PATCH :id | `/api/parties/customers` | read all; write OWNER, MANAGER, CASHIER |
| GET, POST, GET :id, PATCH :id | `/api/parties/suppliers` | read all; write OWNER, MANAGER |

Lists accept `q`, `limit` (≤100), `offset`, `include_inactive=true`; products also `category_id`. Responses: `{ data }` or `{ data, page: { limit, offset, hasMore } }`; errors keep the existing `{ error }` shape plus `code` and `requestId`. Request fields are snake_case column names; unknown fields (e.g. `business_id`) are rejected. Money/quantities are decimal strings.

Creating a business also creates settings, a primary `MAIN` branch, a default `MAIN-FLOOR` stock location, 8 default units and the OWNER membership in one transaction.

## Commands run
- Fresh DB: `node Database/migrate.js` → migrations 001, 002, 004, 005 and 007 applied; second run → "up to date"
- `RUN_DB_TESTS=1 node --env-file=.env.test --test test/tenant-isolation.test.js` using the configured master account → API-level cross-tenant header and ID access checks, composite-FK validation, input validation, price history, cashier permissions, last-owner guard and audit logging. Master credentials bypass normal least-privilege boundaries; do not treat RLS as a security boundary for this deployment.
- Seed run twice → creates once, then reports existing

## Exit criteria
- [x] Clean migration on an empty local database (PostgreSQL 16 in sandbox; target is 17)
- [ ] Clean migration on the RDS staging database — run the documented one-off migration
- [x] Tenant A cannot read/write tenant B through API-level authorization and tenant-scoped query tests
- [ ] RDS shows automated backup retention > 0 (≥ 7 days) and Public access = No — console check

## AWS console (owner)
VPC with public + private subnets in two AZs; RDS SG allowing TCP 5432 only from the EC2 SG; DB subnet group (private); RDS PostgreSQL with KMS encryption, Public access **No**, automated backups 7 days; private EC2 environment file containing the RDS master credentials. The existing RDS instance satisfies most of this; verify encryption and backup retention.

## Decisions / risks
- See ADR-002 (stack, migrations, auth mapping, header tenancy).
- Database access decision: API, worker and migrations use the RDS master account from `backend/.env`. This increases the impact of application compromise; preserve explicit tenant authorization and filters.
- Risk: `businesses.slug` is globally unique; slugs are generated with an id suffix so they never collide or reveal other tenants.
