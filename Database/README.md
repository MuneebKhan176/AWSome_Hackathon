# Database setup

Target: **standard Amazon RDS for PostgreSQL** (not an Aurora cluster endpoint).

## RDS and network

- PostgreSQL 17, region `ap-southeast-2`, port `5432`, database `postgres`.
- Enable IAM DB authentication for the recommended EC2 runtime setup.
- Keep Public access **No**.
- Allow inbound TCP 5432 on the RDS security group from the EC2 security group only.
- EC2 and RDS must share a VPC or have private routing.

Set `DB_HOST` to the current RDS DB instance endpoint in `backend/.env`.

## TLS

From the repository root:

```bash
curl -o Database/global-bundle.pem https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem
```

Keep `DB_SSL=true` and `DB_SSL_CA=Database/global-bundle.pem`. The bundle is ignored by Git.

## One-time schema migration (use the RDS master account)

The password in `DB_PASSWORD` is always the password for the username in `DB_USER`. A master password does **not** authenticate as `karobar_app`.

1. Edit `backend/.env` temporarily. Set `DB_USER` to the exact master username shown in RDS → Databases → your DB instance → Configuration. Set `DB_PASSWORD` to that master user's password. Do not assume the master username is `postgres`.
2. From the repository root on EC2, run the migration inside the already-built backend image (the EC2 host does not need npm):

   ```bash
   docker compose run --rm --no-deps backend node Database/migrate.js
   ```

3. The numbered SQL migrations create/configure the `karobar_app` runtime role and grant its application permissions.
4. Immediately restore the runtime settings below. Do not leave the API configured with the master account.

If the migration reports that a role or object already exists, inspect the exact migration error before changing or dropping anything.

## Recommended EC2 runtime: IAM authentication

After the migration, set these values in `backend/.env`:

```dotenv
AWS_REGION=ap-southeast-2
DB_HOST=YOUR_RDS_INSTANCE_ENDPOINT
DB_PORT=5432
DB_NAME=postgres
DB_USER=karobar_app
DB_PASSWORD=
DB_SSL=true
DB_SSL_CA=Database/global-bundle.pem
```

Attach an EC2 instance profile allowing `rds-db:connect` on this exact DB-user ARN:

```text
arn:aws:rds-db:ap-southeast-2:ACCOUNT_ID:dbuser:DBI_RESOURCE_ID/karobar_app
```

Get `DBI_RESOURCE_ID` from RDS → Databases → instance → Configuration. It is not the DB identifier or endpoint. Do not store AWS access keys in `.env`.

Then recreate the backend and test the connection:

```bash
docker compose up -d --force-recreate backend
docker compose exec backend node Database/test-connection.js
```

## Alternative: password authentication for karobar_app

If you do not want IAM authentication, set a separate password for the PostgreSQL role `karobar_app` using an administrator session (for example, connect as the RDS master user and run the interactive psql command `\\password karobar_app`). Then set both values together in `backend/.env`:

```dotenv
DB_USER=karobar_app
DB_PASSWORD=THE_PASSWORD_ASSIGNED_TO_KAROBAR_APP
```

The RDS master password is not the application user's password. Never use the master account for the running API.

## Test and migration rules

- On EC2, use the Docker commands above; npm does not need to be installed on the host.
- `migrate.js` records every applied file in `schema_migrations` (filename + SHA-256) and applies each new file once, in its own transaction, under an advisory lock. Files 001-003 predate tracking; they are re-runnable, so an existing database simply adopts them on the next run.
- Never edit a file that has been applied: the runner rejects a changed checksum. Add a new numbered file instead (forward-fix).
- Each phase adds its own numbered files and the matching least-privilege grants for `karobar_app` (Phase 02: `004`-`006`). The runtime role never gets DELETE on business tables; records are deactivated or archived.
- Tenant tables have row-level security. The runtime role is not the table owner, so policies apply to it; the migration/owner role bypasses them for maintenance.
- Keep the runtime role least-privileged.
- Never commit `.env`, passwords, AWS keys, or private keys.

## Local development database

`infra/compose/docker-compose.local.yml` runs a disposable `postgres-dev` on an internal-only network. See the root README for commands. It is a development fixture only; RDS remains the system of record.
