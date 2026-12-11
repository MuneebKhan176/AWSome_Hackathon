# Database setup

Target: **standard Amazon RDS for PostgreSQL** (not the retired Aurora cluster endpoint).

## RDS and network
- PostgreSQL 17, region `ap-southeast-2`, port `5432`, database `postgres`.
- Enable IAM DB authentication; keep Public access **No**.
- Allow inbound TCP 5432 on the RDS security group from the EC2 security group only.
- EC2 and RDS must share a VPC or have private routing.

Set `DB_HOST` to the current RDS DB instance endpoint in `backend/.env`.

## TLS
From the repository root:

```bash
curl -o Database/global-bundle.pem https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem
```

Keep `DB_SSL=true` and `DB_SSL_CA=Database/global-bundle.pem`. The bundle is ignored by Git.

## Initial migration
For the one-time migration only, set `DB_USER=postgres` and `DB_PASSWORD` to the RDS master password in `backend/.env`. Then run:

```bash
npm run db:migrate
```

This applies numbered SQL files and creates the `karobar_app` runtime role. Never run the API as the master user.

## Runtime IAM authentication
Restore these settings in `backend/.env`:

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

## Test and migration rules
- On EC2, run `npm run db:test` with the runtime IAM settings.
- Add schema changes as new, numbered, re-runnable SQL files.
- Update `003_app_user.sql` grants whenever API queries need additional operations.
- Keep the runtime role least-privileged.
- Never commit `.env`, passwords, AWS keys, or private keys.
