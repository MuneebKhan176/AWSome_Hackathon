# Karobar, Redefined (KarobarPulse)

AWSome Build Hackathon 1.0 (GIKI). React + Tailwind frontend, Node/Express API + background worker, PostgreSQL 17 on a **standard Amazon RDS for PostgreSQL DB instance**, using the 14-table **Reduced MVP Architecture** (ADR-003).

**Current phase:** Phases 01-06 code complete (runtime contract, multi-tenant foundation, master data, validation hardening, orders & expenses, simple stock, analytics dashboards, S3 media, product images, store wallets, screenshot payment approvals & wallet analytics). Status: [docs/progress/PHASE_STATUS.md](docs/progress/PHASE_STATUS.md).

## Setup (Node.js 20.6+)

1. `npm install` from the repository root.
2. `cp backend/.env.example backend/.env` and set `JWT_SECRET` (`node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`).
3. Set `DB_HOST` to the endpoint of the **current standard RDS DB instance** (RDS → Databases → instance → Connectivity & security). Not an Aurora cluster endpoint.
4. `curl -o Database/global-bundle.pem https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem`
5. RDS networking: Public access **No**; inbound TCP 5432 on the RDS security group **from the EC2 security group only**; same VPC.
6. Configure the **single RDS master account** in `backend/.env`: set `DB_USER` to the exact master username shown in RDS → Databases → your DB instance → Configuration, and `DB_PASSWORD` to that same user's password. The API, worker and migration container all use this same account. Run `docker compose up -d --build`; Compose runs the migration before starting the API. Details: [Database/README.md](Database/README.md).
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
npm test -w backend                                   # unit + mocked API validation tests (no database)
# Database integration tests: use the same master credentials from backend/.env
RUN_DB_TESTS=1 node --env-file=.env --test test/tenant-isolation.test.js test/transactions.test.js test/dashboards.test.js   # from backend/
```

## API

Auth (existing, unchanged): `POST /api/auth/signup` · `POST /api/auth/login` · `GET /api/auth/me`.
Health: `GET /api/health` (liveness) · `GET /api/health/ready` (database).

Business routes need `Authorization: Bearer <token>`; tenant routes also need `X-Business-Id: <business uuid>` from `GET /api/businesses`. Retriable transaction POSTs (`POST /api/orders`, `POST /api/expenses`) accept `Idempotency-Key`.

| Area | Routes |
|---|---|
| Businesses | `GET/POST /api/businesses` · `GET/PATCH /api/business` · `GET/PATCH /api/business/settings` |
| Team | `/api/business/branches` · `/api/business/members` · `/api/business/payment-accounts` · `/api/business/payment-focals` |
| Catalogue | `/api/catalog/{categories,units,products,stock-locations}` · `GET /api/catalog/products/:id/price-history` · `POST /api/catalog/products/:id/adjust-stock` |
| Parties | `/api/parties/{customers,suppliers}` |
| Orders (`SALE`) | `GET/POST /api/orders` · `GET /api/orders/:id` · `POST /api/orders/:id/{complete,payment,approve-payment,reject-payment,resubmit-payment,cancel}` |
| Expenses (`EXPENSE`) | `GET /api/expenses/categories` · `GET/POST /api/expenses` · `GET /api/expenses/:id` · `POST /api/expenses/:id/{mark-paid,cancel}` |
| Transactions | `GET /api/transactions` · `GET /api/transactions/:id` |
| Dashboards | `GET /api/dashboards/{spendings,orders,earnings,wallets}` |
| Files (S3) | `POST /api/files/{presign-upload,presign-views,upload}` · `GET /api/files/presign-view` |
| Audit | `GET /api/audit-logs` |

Contracts, roles and validation rules: [docs/phases/PHASE-02.md](docs/phases/PHASE-02.md), [docs/phases/PHASE-03.md](docs/phases/PHASE-03.md), [docs/phases/PHASE-04.md](docs/phases/PHASE-04.md), and [docs/phases/PHASE-05.md](docs/phases/PHASE-05.md), and [docs/phases/PHASE-06.md](docs/phases/PHASE-06.md).

## Docker deployment (EC2 + Amazon RDS)

Three services from root `docker-compose.yml`: `frontend` (Nginx reverse proxy, port 80), `backend` (API) and one-shot `db-migrate` (both backend services use the same image). No database container; PostgreSQL stays on private RDS.

1. On EC2: clone, `cp backend/.env.example backend/.env`, set `JWT_SECRET`, `DB_HOST`, `DB_USER` to the exact RDS master username, `DB_PASSWORD` to that master's password, `DB_SSL=true`, `DB_SSL_CA=Database/global-bundle.pem`, and download the CA bundle as above.
2. **There is only one PostgreSQL login identity in this application: the RDS master account.** API, worker and migrations use it. Do not create an application database user, configure IAM DB authentication, or use a second username.
3. Before applying this change to an existing deployment, stop the old API so it releases any legacy database sessions: `docker compose stop backend`.
4. `docker compose up -d --build`, then `docker compose ps -a` and `docker compose logs -f backend db-migrate`.
5. The `db-migrate` service runs before the API and applies pending schema migrations (`001`–`010`). The application itself does not create, connect as, or depend on a separate application database login.
6. Later changes: `git pull`, then `docker compose up -d --build`.

Never open ports 5000 or 5432 publicly. The RDS master password is required in the private `backend/.env` because every process uses the master account. Never commit or share `.env`, AWS access keys or private keys (`*.pem`). **Security warning:** this grants the API and worker broad database privileges; use a restricted network, keep the secret private, and preserve tenant authorization and explicit tenant filters in application code.

## Project docs

`Claude.md` (live handoff) → `Agents.md` (rules) → `docs/progress/PHASE_STATUS.md` → current `docs/phases/PHASE-NN.md`. Architecture decisions: [docs/decisions/ADR-003-reduced-mvp-schema.md](docs/decisions/ADR-003-reduced-mvp-schema.md). Repository paths: [docs/architecture/REPOSITORY_MAP.md](docs/architecture/REPOSITORY_MAP.md).
