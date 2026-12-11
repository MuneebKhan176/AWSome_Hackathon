# Database setup

Target: **standard Amazon RDS for PostgreSQL** (not an Aurora cluster endpoint).

## One database identity

This project deliberately uses **only the RDS master database account**. The API, worker, and migration container all read the same `DB_USER` and `DB_PASSWORD` from `backend/.env`.

- `DB_USER`: exact master username shown in RDS → Databases → your DB instance → Configuration.
- `DB_PASSWORD`: password belonging to that exact master username.
- Do not create `karobar_app` or any other application login.
- Do not configure IAM database authentication for this application.

Copy `backend/.env.example` to `backend/.env` and fill in the master username/password and RDS endpoint. Never commit or share the real env file.

## Schema layout (16 SQL tables total, ADR-003 plus B2B messaging)

- Migrations `001`–`007`: 13 Phase 02 core, tenant, catalogue, and party tables (plus `schema_migrations` tracking table).
- Migration `008_business_transactions.sql`: 14th and final business SQL table `business_transactions` (combined `SALE` orders and `EXPENSE` records with JSONB line snapshots, inline `idempotency_key`, `public_tracking_token`, `email_status`, and S3 keys).
- Migration `009_products_current_stock.sql`: adds only `products.current_stock` (no extra tables; 14 SQL tables total).
- Migration `010_phase6_s3_and_wallet_payments.sql`: adds `products.image_s3_key` and wallet payment proof/approval columns + check constraints on `business_transactions` (still 14 SQL tables total).
- Migration `011_customer_marketplace.sql` and `012_customer_order_business_visibility.sql`: customer marketplace and visibility changes (no additional core tables beyond those already counted).
- Migration `013_live_chat.sql`: adds `live_chat_conversations` and `live_chat_messages` (16 SQL tables total). The module lives in `Live Chat/`; media bytes remain in private S3 and only object keys/metadata are stored in PostgreSQL.
- Do not add `order_items`, `expenses`, `payments`, `inventory_movements`, `outbox_events`, `file_assets`, or `idempotency_records` tables.

## RDS networking and TLS

- PostgreSQL 17, region `ap-southeast-2`, port `5432`, database `postgres`.
- Keep Public access **No**.
- Allow inbound TCP 5432 on the RDS security group from the EC2 security group only.
- EC2 and RDS must share a VPC or have private routing.

Set `DB_HOST` to the current RDS DB instance endpoint, not an Aurora cluster endpoint.

From the repository root:

```bash
curl -o Database/global-bundle.pem https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem
```

Keep `DB_SSL=true` and `DB_SSL_CA=Database/global-bundle.pem`. The bundle is ignored by Git.

## EC2 deployment and migrations

On EC2:

```bash
cp backend/.env.example backend/.env
nano backend/.env
docker compose up -d --build
docker compose ps -a
docker compose logs --tail=100 db-migrate
docker compose logs --tail=100 backend
```

The `db-migrate` one-shot service uses the same `backend/.env` as the API. Compose waits for migrations to complete successfully before starting the API. Do not create a second bootstrap env file.

The numbered migrations are tracked in `schema_migrations`. Migration 007 recreates tenant policies, and migration 008 creates `business_transactions` with RLS enabled. The old application-role creation and grants migrations have been removed from the active migration set. The application does not depend on any second database login. An unused legacy role that may remain in an existing RDS instance is not used by this application.

## Important security trade-off

The RDS master account has broad privileges and can bypass row-level security. Since the API and worker use that account, PostgreSQL grants and RLS are **not** a security boundary against a compromised application process. Keep RDS private, restrict inbound access to EC2, protect `backend/.env`, and preserve all application-level membership checks and explicit `business_id` filters. Never expose database credentials to the frontend.

## Migration rules

- On EC2, use Docker commands above; npm does not need to be installed on the host.
- `migrate.js` records applied files in `schema_migrations` (filename + SHA-256), applying each new file once in its own transaction under an advisory lock.
- Never edit a migration already applied to a database. Add a new numbered file instead.
- Never commit `.env`, passwords, AWS keys, or private keys.

## Local development database

`infra/compose/docker-compose.local.yml` runs a disposable `postgres-dev` on an internal-only network. See the root README for commands. It is a development fixture only; RDS remains the system of record.
