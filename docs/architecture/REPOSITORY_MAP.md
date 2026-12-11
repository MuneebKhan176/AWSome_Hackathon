# Repository map (actual paths)

The phase documents describe a *target* layout. This file records where each concern really lives. Adapt every phase delta to these paths; do not move working code to match the target tree.

| Target path (phase docs) | Actual path | Notes |
|---|---|---|
| `AGENTS.md`, `CLAUDE.md` | `Agents.md`, `Claude.md` | Existing file names kept (case matters on Linux). |
| `frontend/` | `frontend/` | React 19 + Tailwind 4 (`Dashboard`, `OrdersPage`, `ExpensesPage`, `TransactionsPage`, `TransactionDetailModal`). Auth (`Auth.jsx`, `main.jsx`) untouched. |
| existing auth | `backend/Authentication_System/` | HS256 JWT, `users` table. **Do not modify.** |
| `backend/src/server.ts` | `backend/server.js` | API entrypoint (JavaScript, CommonJS). |
| `backend/src/worker.ts` | `backend/worker.js` | Worker entrypoint, same image. |
| `backend/src/app.ts` | `backend/src/app.js` | Express app factory. |
| `backend/src/config/env.ts` | `backend/src/config/env.js` | Fail-fast env validation (API + worker + DB + Phase 03 flags). |
| `backend/src/platform/*` | `backend/src/platform/{database,tenancy,audit,http,health,math,observability}/` | Includes `math/decimal.js` BigInt fixed-point money/qty helpers. |
| `backend/src/modules/*` | `backend/src/modules/{businesses,catalog,parties,transactions}/` | Phase 02 modules + Phase 03 `transactions` (`orders`, `expenses`, `transactions`). |
| SQL migrations | `Database/001_*.sql`–`008_*.sql` | Numbered SQL run by `Database/migrate.js` (see ADR-002, ADR-003). |
| DB pool | `Database/db.js` | Shared by auth and new modules. |
| `backend/src/seeds/` | `backend/src/seeds/demo-business.js` | Labelled SAMPLE seed data. |
| tests | `backend/test/*.test.js` | `node:test`, no extra deps (`env`, `validate`, `decimal`, `api-validation`, `tenant-isolation`, `transactions`). |
| `infra/compose/docker-compose.local.yml` | same | Local only. Production compose stays at root `docker-compose.yml` until Phase 10. |
| root `.env.example` | `backend/.env.example` | Working template; snapshots in `env-checkpoints/`. |

Not part of the app: `hackathon_instance_jey_pair.pem` must never be committed or shared (it is git-ignored).
