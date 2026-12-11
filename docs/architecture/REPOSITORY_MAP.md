# Repository map (actual paths)

The phase documents describe a *target* layout. This file records where each concern really lives. Adapt every phase delta to these paths; do not move working code to match the target tree.

| Target path (phase docs) | Actual path | Notes |
|---|---|---|
| `AGENTS.md`, `CLAUDE.md` | `Agents.md`, `Claude.md` | Existing file names kept (case matters on Linux). |
| `frontend/` | `frontend/` | React 19 + Vite + Tailwind 4. Untouched in Phases 01-02. |
| existing auth | `backend/Authentication_System/` | HS256 JWT, `users` table. **Do not modify.** |
| `backend/src/server.ts` | `backend/server.js` | API entrypoint (JavaScript, CommonJS). |
| `backend/src/worker.ts` | `backend/worker.js` | Worker entrypoint, same image. |
| `backend/src/app.ts` | `backend/src/app.js` | Express app factory. |
| `backend/src/config/env.ts` | `backend/src/config/env.js` | Fail-fast env validation. |
| `backend/src/platform/*` | `backend/src/platform/{database,tenancy,audit,http,health,observability}/` | |
| `backend/src/modules/*` | `backend/src/modules/{businesses,catalog,parties}/` | Phase 02 modules. |
| `backend/prisma/migrations/0002_tenant_master` | `Database/004_*.sql`-`006_*.sql` | Numbered SQL run by `Database/migrate.js` (see ADR-002). |
| DB pool | `Database/db.js` | Shared by auth and new modules. |
| `backend/src/seeds/` | `backend/src/seeds/demo-business.js` | |
| tests | `backend/test/*.test.js` | `node:test`, no extra deps. |
| `infra/compose/docker-compose.local.yml` | same | Local only. Production compose stays at root `docker-compose.yml` until Phase 10. |
| root `.env.example` | `backend/.env.example` | Working template; snapshots in `env-checkpoints/`. |

Not part of the app: `hackathon_instance_jey_pair.pem` must never be committed or shared (it is git-ignored).
