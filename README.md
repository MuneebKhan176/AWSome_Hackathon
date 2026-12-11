# Karobar, Redefined (KarobarPulse)

AWSome Build Hackathon 1.0 (GIKI). React + Tailwind frontend, Node/Express API + background worker, PostgreSQL 17 on a **standard Amazon RDS for PostgreSQL DB instance**.

**Current phase:** Phases 01-02 code complete (runtime contract, multi-tenant foundation, master data). Next: Phase 03 (orders and inventory). Status: [docs/progress/PHASE_STATUS.md](docs/progress/PHASE_STATUS.md).

## Setup (Node.js 20.6+)

1. `npm install` from the repository root.
2. `cp backend/.env.example backend/.env` and set `JWT_SECRET` (`node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`).
3. Set `DB_HOST` to the endpoint of the **current standard RDS DB instance** (RDS → Databases → instance → Connectivity & security). Not an Aurora cluster endpoint.
4. `curl -o Database/global-bundle.pem https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem`
5. RDS networking: Public access **No**; inbound TCP 5432 on the RDS security group **from the EC2 security group only**; same VPC.
6. Migrate (one-off, as the RDS master): temporarily set `DB_USER`/`DB_PASSWORD` to the exact master username and its password, run `npm run db:migrate` (or on EC2 `docker compose run --rm --no-deps backend node Database/migrate.js`), then **immediately** restore `DB_USER=karobar_app` and `DB_PASSWORD=` (IAM auth). Details: [Database/README.md](Database/README.md).
7. Optional sample data (after signing up in the app): set `SEED_OWNER_EMAIL` and run `npm run seed:demo -w backend`.

The env file is validated at startup; the API refuses to start and lists every missing/invalid setting.

## Run locally

```bash
npm run backend                 # API on http://localhost:5000
npm run worker -w backend       # background worker (separate process)
npm run frontend                # http://localhost:5173 (proxies /api to :5000)
```

### Local stack with Docker (disposable postgres-dev)

Add `LOCAL_DB_PASSWORD` to `backend/.env`, then:

```bash
docker compose -f infra/compose/docker-compose.local.yml --env-file backend/.env up -d --build postgres-dev
docker compose -f infra/compose/docker-compose.local.yml --env-file backend/.env --profile maintenance run --rm db-maintenance
docker compose -f infra/compose/docker-compose.local.yml --env-file backend/.env up -d api worker
curl http://127.0.0.1:5000/api/health/ready
```

`postgres-dev` is on an internal-only network; only `api`, `worker` and the one-off `db-maintenance` reach it. It is never used for production.

## Tests

```bash
npm test -w backend                                   # unit tests (no database)
# Tenant-isolation test: needs a migrated DB and the runtime role (karobar_app), not the owner
RUN_DB_TESTS=1 node --env-file=.env.test --test test/tenant-isolation.test.js   # from backend/
```

## API

Auth (existing, unchanged): `POST /api/auth/signup` · `POST /api/auth/login` · `GET /api/auth/me`.
Health: `GET /api/health` (liveness) · `GET /api/health/ready` (database).

Business routes need `Authorization: Bearer <token>`; tenant routes also need `X-Business-Id: <business uuid>` from `GET /api/businesses`.

| Area | Routes |
|---|---|
| Businesses | `GET/POST /api/businesses` · `GET/PATCH /api/business` · `GET/PATCH /api/business/settings` |
| Team | `/api/business/branches` · `/api/business/members` |
| Catalogue | `/api/catalog/{categories,units,products,stock-locations}` · `GET /api/catalog/products/:id/price-history` |
| Parties | `/api/parties/{customers,suppliers}` |
| Audit | `GET /api/audit-logs` |

Full contract, roles and fields: [docs/phases/PHASE-02.md](docs/phases/PHASE-02.md).

## Docker deployment (EC2 + Amazon RDS)

Three services from root `docker-compose.yml`: `frontend` (Nginx reverse proxy, port 80), `backend` (API) and one-shot `db-migrate` (both backend services use the same image). No database container; PostgreSQL stays on private RDS.

1. On EC2: clone, `cp backend/.env.example backend/.env`, set `JWT_SECRET`, `DB_HOST`, `DB_USER=karobar_app`, `DB_PASSWORD=`, `DB_SSL=true`, `DB_SSL_CA=Database/global-bundle.pem`, and download the CA bundle as above.
2. The EC2 instance profile must allow `rds-db:connect` for the DB resource ID and `karobar_app`. With IMDSv2, set the metadata hop limit to 2 so containers can get role credentials.
3. `docker compose up -d --build`, then `docker compose ps` and `docker compose logs -f backend worker`.
4. Migrate with the one-off command in Setup step 6, then `docker compose up -d --force-recreate backend worker` and `docker compose exec backend node Database/test-connection.js`.
5. Later changes: `git pull`, run the migration if `Database/` changed, then `docker compose up -d --build`.

Never open ports 5000 or 5432 publicly. Never place AWS access keys, the RDS master password or private keys (`*.pem`) in the runtime env file, the repo, or shared archives.

## Project docs

`Claude.md` (live handoff) → `Agents.md` (rules) → `docs/progress/PHASE_STATUS.md` → current `docs/phases/PHASE-NN.md`. Repository paths: [docs/architecture/REPOSITORY_MAP.md](docs/architecture/REPOSITORY_MAP.md).
