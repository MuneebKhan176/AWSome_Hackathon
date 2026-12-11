# Database setup

Target: **standard Amazon RDS for PostgreSQL** (not an Aurora cluster endpoint).

## RDS and network

- PostgreSQL, region `ap-southeast-2`, port `5432`, database `postgres`.
- Enable IAM DB authentication for the recommended EC2 runtime setup.
- Keep Public access **No**.
- Allow inbound TCP 5432 on the RDS security group from the EC2 security group only.
- EC2 and RDS must share a VPC or have private routing.

Set `DB_HOST` to the current RDS DB instance endpoint.

## TLS certificate

From the repository root, download the AWS RDS CA bundle:

```bash
curl -o Database/global-bundle.pem https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem
```

On Windows PowerShell:

```powershell
Invoke-WebRequest -Uri "https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem" -OutFile ".\\Database\\global-bundle.pem"
```

Verify that `Database/global-bundle.pem` is a **file**, not a directory, and has a non-zero size. Keep `DB_SSL=true` and `DB_SSL_CA=Database/global-bundle.pem`. The certificate bundle is ignored by Git and mounted read-only into the containers.

## Automatic database initialization with Docker Compose

The Compose stack now includes a one-shot `db-migrate` service. It runs the numbered SQL files in `Database/` using the RDS administrator credentials, creating the schema and the `karobar_app` role before the backend starts.

1. Create the backend runtime file from the template:

   ```bash
   cp backend/.env.example backend/.env
   ```

   In `backend/.env`, configure `JWT_SECRET`, `DB_HOST`, and the runtime database values:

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

2. Create the separate bootstrap credentials file:

   ```bash
   cp backend/.env.bootstrap.example backend/.env.bootstrap
   ```

   In `backend/.env.bootstrap`, set the same RDS endpoint and the **exact RDS master username and its matching master password**. This file is used only by the `db-migrate` container. Do not put the master password in `backend/.env`, and never commit `backend/.env.bootstrap`.

3. Ensure the RDS security group allows inbound TCP 5432 from the EC2 instance security group, and download the CA bundle as described above.

4. From the repository root, run the single deployment command:

   ```bash
   docker compose up -d --build
   ```

   Compose builds the backend image, runs `Database/migrate.js` in the one-shot `db-migrate` service, and starts the backend only if all migrations complete successfully. The frontend then starts after the backend health check passes. If migration fails, Compose does not start the backend; inspect it with:

   ```bash
   docker compose logs db-migrate
   ```

5. Check the stack:

   ```bash
   docker compose ps
   docker compose logs --tail=100 db-migrate backend
   ```

The migrations are designed to be re-runnable (`IF NOT EXISTS` checks and guarded role creation). Compose may run them again on a subsequent stack startup; they must remain safe to reapply.

## EC2 IAM permission for runtime

Attach an EC2 instance profile allowing `rds-db:connect` on this exact DB-user ARN:

```text
arn:aws:rds-db:ap-southeast-2:ACCOUNT_ID:dbuser:DBI_RESOURCE_ID/karobar_app
```

Get `DBI_RESOURCE_ID` from RDS → Databases → instance → Configuration. It is not the DB identifier or endpoint. Do not store AWS access keys in either environment file.

The backend runs as `karobar_app` with an empty `DB_PASSWORD`, so `Database/db.js` requests IAM authentication tokens. The master credentials are not passed to the backend container.

## Alternative: password authentication for karobar_app

If IAM authentication is not being used, assign a separate password to the PostgreSQL role `karobar_app` using an administrator session (for example, connect as the RDS master user and run the interactive psql command `\\password karobar_app`). Then set `DB_PASSWORD` in the runtime `backend/.env` to that role's own password. Never use the RDS master account for the running API.

## Migration rules

- Add schema changes as new, numbered, re-runnable SQL files in `Database/`.
- The migration service executes every `.sql` file in filename order.
- Update `003_app_user.sql` grants whenever API queries need additional operations.
- Keep the runtime role least-privileged.
- Never commit `.env`, `.env.bootstrap`, passwords, AWS keys, or private keys.
