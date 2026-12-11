# Claude handoff

Read `Agents.md` (rules), then `docs/progress/PHASE_STATUS.md`. Do not scan the whole repo.

- **Last done:** Phases 01-02 code complete. API/worker split, env validation, health, request IDs, tracked migrations, 13 tenant/master-data tables with RLS + composite FKs, business/branch/member/settings/catalogue/party/audit APIs, demo seed, tenant-isolation test (passing).
- **Open checks:** run local Compose stack once (Phase 01); run `Database/migrate.js` on RDS and confirm backups ≥ 7 days + Public access No (Phase 02). Then record commit SHAs.
- **Next phase:** 03 — orders, purchasing, receiving, inventory (11 tables).
- **Exact next action:** write `Database/008_operations.sql` (+ RLS policy file) for the Phase 03 tables, then `backend/src/platform/idempotency/` and `backend/src/modules/operations/`.
- **Affected directories:** `Database/`, `backend/src/modules/operations/`, `backend/src/platform/idempotency/`, `backend/test/`.
- **Migrations applied so far:** 001-006 (`schema_migrations` tracks them).
- **Env checkpoint:** `env-checkpoints/phase-02.env.example`; Phase 03 adds `INVENTORY_*`, `ORDERS_IDEMPOTENCY_REQUIRED`, `IDEMPOTENCY_TTL_HOURS`, `OPERATIONS_DEFAULT_BRANCH_REQUIRED`.
- **Database access decision:** API, worker and migrations all use the RDS master account from `backend/.env`. Do not add a second database login role or IAM DB authentication. This is a deliberate privilege trade-off; preserve tenant checks and explicit filters. Keep `hackathon_instance_jey_pair.pem` out of git and shared zips.
