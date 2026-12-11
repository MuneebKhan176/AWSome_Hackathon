# Karobar, Redefined (KarobarPulse)

AWSome Build Hackathon 1.0 (GIKI). React + Tailwind frontend, Node/Express API + background worker, PostgreSQL 17 on a **standard Amazon RDS for PostgreSQL DB instance**, using the **Reduced MVP Architecture** (ADR-003), plus separate B2B messaging and opt-in customer support.

**Current phase:** Phases 01-06 cover the core ERP/marketplace. Phases 07-09 add B2B messaging, customer support workflows, and optional organization-specific policy bots. Status: [docs/progress/PHASE_STATUS.md](docs/progress/PHASE_STATUS.md).

## Setup (Node.js 20.6+)

1. `npm install` from the repository root.
2. `cp backend/.env.example backend/.env` and set `JWT_SECRET` (`node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`).
3. Set `DB_HOST` to the endpoint of the **current standard RDS DB instance** (RDS → Databases → instance → Connectivity & security). Not an Aurora cluster endpoint.
4. `curl -o Database/global-bundle.pem https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem`
5. RDS networking: Public access **No**; inbound TCP 5432 on the RDS security group **from the EC2 security group only**; same VPC.
6. Configure the existing RDS master account in `backend/.env` for the API and migrations. Also set a separate random `SUPPORT_DB_PASSWORD` and `SUPPORT_AGENT_INTERNAL_TOKEN`. Copy `support-agent/.env.example` to `support-agent/.env`, set `SUPPORT_DB_PASSWORD` and `SUPPORT_AGENT_INTERNAL_TOKEN` to the same values as the backend env, and add a Gemini API key from AI Studio. Run `docker compose up -d --build`; migrations and reader-user setup run before the support-agent starts. The main backend does not depend on the support-agent. Details: [Database/README.md](Database/README.md).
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
| Customer support | `GET /api/marketplace/businesses/:slug/support` · `/api/customer-support/*` · organization inbox/settings at `/api/support/*` |

Contracts, roles and validation rules: [docs/phases/PHASE-02.md](docs/phases/PHASE-02.md), [docs/phases/PHASE-03.md](docs/phases/PHASE-03.md), [docs/phases/PHASE-04.md](docs/phases/PHASE-04.md), and [docs/phases/PHASE-05.md](docs/phases/PHASE-05.md), and [docs/phases/PHASE-06.md](docs/phases/PHASE-06.md).

## Docker deployment (EC2 + Amazon RDS)

Five services from root `docker-compose.yml`: `frontend` (Nginx reverse proxy, port 80), `backend` (API), one-shot `db-migrate`, one-shot `db-support-user-init`, and `support-agent` (isolated Node.js/Gemini service, internal port 7100). No database container; PostgreSQL stays on private RDS. The API does not depend on the support-agent.

1. On EC2: clone, copy both env examples (`backend/.env.example` → `backend/.env` and `support-agent/.env.example` → `support-agent/.env`), set `JWT_SECRET`, `DB_HOST`, `DB_USER` and `DB_PASSWORD` for the existing RDS master, keep `DB_SSL=true` and `DB_SSL_CA=Database/global-bundle.pem`, and download the CA bundle as above.
2. Generate `SUPPORT_DB_PASSWORD` and `SUPPORT_AGENT_INTERNAL_TOKEN` in `backend/.env`. Put the same two values in the matching fields in `support-agent/.env`. Set `GEMINI_API_KEY` in the support-agent env and confirm the configured model is available on your AI Studio free-tier project. The one-shot setup creates `karobar_support_reader`, a no-bypass read-only role. The support-agent never receives the master credentials.
3. Before applying this change to an existing deployment, stop the old API so it releases any legacy database sessions: `docker compose stop backend`.
4. `docker compose up -d --build`, then `docker compose ps -a` and `docker compose logs -f backend db-migrate db-support-user-init support-agent`.
5. `db-migrate` applies pending migrations (`001`–`015`); `db-support-user-init` creates the read-only support database identity. `backend` is gated only on `db-migrate`, not on `support-agent` or its health.
6. Later changes: `git pull`, then `docker compose up -d --build`.

Never open ports 5000 or 5432 publicly. The RDS master password stays in private `backend/.env`; the read-only support password is shared only with the support agent via its private env file. Never commit or share `.env`, AWS access keys or private keys (`*.pem`). **Security warning:** this grants the API and worker broad database privileges; use a restricted network, keep the secret private, and preserve tenant authorization and explicit tenant filters in application code.

## Project docs

`Claude.md` (live handoff) → `Agents.md` (rules) → `docs/progress/PHASE_STATUS.md` → current `docs/phases/PHASE-NN.md`. Architecture decisions: [docs/decisions/ADR-003-reduced-mvp-schema.md](docs/decisions/ADR-003-reduced-mvp-schema.md). Repository paths: [docs/architecture/REPOSITORY_MAP.md](docs/architecture/REPOSITORY_MAP.md).
