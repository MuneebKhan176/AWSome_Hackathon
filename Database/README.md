# Database setup

Target: **standard Amazon RDS for PostgreSQL** (not an Aurora cluster endpoint).

## Database identities

The main API, worker and schema migrator use the RDS master account from `backend/.env`, as in the existing deployment. The isolated support-agent is the exception: it connects as a dedicated PostgreSQL login named `karobar_support_reader`.

- `DB_USER` and `DB_PASSWORD`: the exact RDS master username/password used by the existing API and migrations.
- `SUPPORT_DB_PASSWORD`: generate a separate random 32+ character password. The one-shot `db-support-user-init` container creates/rotates `karobar_support_reader` after migrations.
- Copy `support-agent/.env.example` to `support-agent/.env`. Set its `SUPPORT_DB_PASSWORD` to the same value as `backend/.env`, and set `SUPPORT_AGENT_INTERNAL_TOKEN` to the same random token configured in the backend.
- The support reader has no superuser, create-role, create-database, or bypass-RLS privileges. Its transactions default to read-only. It receives SELECT grants only for verified customer orders, global support FAQ/RAG, and organization policy chunks. RLS limits policy-chunk retrieval to the selected business id.
- Do not create a general-purpose application login such as `karobar_app`, and do not configure IAM database authentication for this project.

Copy `backend/.env.example` to `backend/.env`, fill in the master credentials and RDS endpoint, then copy `support-agent/.env.example` to `support-agent/.env`. Never commit or share either real env file.

## Schema layout (24 CREATE TABLE statements across migrations, plus schema_migrations)

- Migrations `001`–`007`: 13 Phase 02 core, tenant, catalogue, and party tables (plus `schema_migrations` tracking table).
- Migration `008_business_transactions.sql`: 14th and final business SQL table `business_transactions` (combined `SALE` orders and `EXPENSE` records with JSONB line snapshots, inline `idempotency_key`, `public_tracking_token`, `email_status`, and S3 keys).
- Migration `009_products_current_stock.sql`: adds only `products.current_stock` (no extra tables; 14 SQL tables total).
- Migration `010_phase6_s3_and_wallet_payments.sql`: adds `products.image_s3_key` and wallet payment proof/approval columns + check constraints on `business_transactions` (still 14 SQL tables total).
- Migration `011_customer_marketplace.sql`: adds the `product_reviews` table (15 tables total); `012_customer_order_business_visibility.sql` adds customer order visibility without another table.
- Migration `013_live_chat.sql`: adds `live_chat_conversations` and `live_chat_messages` (16 SQL tables total). The module lives in `Live Chat/`; media bytes remain in private S3 and only object keys/metadata are stored in PostgreSQL.
- Migration `014_support_center.sql`: adds global support FAQs, the platform RAG corpus, customer support conversations/messages and creates the no-login reader role (22 SQL tables including the existing auth users table).
- Migration `015_business_policy_bot.sql`: adds per-organization policy settings and tenant-scoped policy chunks (24 SQL tables including the existing auth users table). Original PDFs are in private S3; extracted text/chunks are in PostgreSQL. The support-agent role can read only selected-tenant chunks through RLS.
- Migration `016_b2b_discover.sql`: adds linked transaction metadata for owner-to-owner business purchases (no new tables). Purchases are recorded as `EXPENSE` / `SUPPLIES` for the buyer and `SALE` for the seller, with inventory changes and both transaction records committed atomically.
- Do not add `order_items`, `expenses`, `payments`, `inventory_movements`, `outbox_events`, `file_assets`, or `idempotency_records` tables. B2B stock procurement continues to use the existing `business_transactions` table.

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

The `db-migrate` one-shot service uses `backend/.env`. The `db-support-user-init` one-shot service runs after migrations and creates the restricted support-reader login. `support-agent` uses `support-agent/.env`; the main API does not depend on that container and continues running if it is unhealthy.

The numbered migrations are tracked in `schema_migrations`. Migration 007 recreates tenant policies, and migration 008 creates `business_transactions` with RLS enabled. The main API still uses the existing RDS master identity. The support-agent alone uses `karobar_support_reader`; it never receives the master username/password and cannot write tickets or application data.

## Important security trade-off

The RDS master account has broad privileges and can bypass row-level security. Since the API and worker use that account, PostgreSQL grants and RLS are **not** a security boundary against a compromised main application process. The support-agent is separated from that risk by its own no-bypass, read-only database identity. Keep RDS private, restrict inbound access to EC2, protect `backend/.env`, and preserve all application-level membership checks and explicit `business_id` filters. Never expose database credentials to the frontend.

## Migration rules

- On EC2, use Docker commands above; npm does not need to be installed on the host.
- `migrate.js` records applied files in `schema_migrations` (filename + SHA-256), applying each new file once in its own transaction under an advisory lock.
- Never edit a migration already applied to a database. Add a new numbered file instead.
- Never commit `.env`, passwords, AWS keys, or private keys.

## Local development database

`infra/compose/docker-compose.local.yml` runs a disposable `postgres-dev` on an internal-only network. See the root README for commands. It is a development fixture only; RDS remains the system of record.
