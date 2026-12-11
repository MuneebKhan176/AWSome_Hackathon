# Karobar, Redefined

AWSome Build Hackathon 1.0 (GIKI). React + Tailwind frontend, Node/Express API, PostgreSQL on a **standard Amazon RDS for PostgreSQL DB instance**.

## Docker deployment (EC2 + Amazon RDS)

The production stack uses Nginx for the frontend and reverse proxy, a Node/Express backend, and PostgreSQL on Amazon RDS. There is no database container.

1. Clone the repository on EC2 and enter the repository root.
2. Create the runtime environment file: `cp backend/.env.example backend/.env`. Set a strong `JWT_SECRET`, the current RDS endpoint in `DB_HOST`, and runtime credentials `DB_USER=karobar_app`, `DB_PASSWORD=`, `DB_SSL=true`, and `DB_SSL_CA=Database/global-bundle.pem`.
3. Create the one-time migration credentials file: `cp backend/.env.bootstrap.example backend/.env.bootstrap`. Set `DB_HOST` to the same RDS endpoint and set `DB_USER` / `DB_PASSWORD` to the exact RDS master username and its matching password.
4. Download the RDS CA bundle: `curl -o Database/global-bundle.pem https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem`. Confirm this path is a file, not a directory.
5. Keep RDS private. Allow inbound TCP 5432 on the RDS security group from the EC2 instance security group. Attach an EC2 instance profile that grants `rds-db:connect` for the RDS DB resource ID and database user `karobar_app`.
6. From the repository root, run:

   ```bash
   docker compose up -d --build
   ```

   Compose runs the one-shot `db-migrate` service first. It executes the numbered SQL migrations, creates/configures `karobar_app`, and exits successfully before the backend is allowed to start. The frontend starts after the backend health check succeeds.

7. Check status and logs:

   ```bash
   docker compose ps
   docker compose logs --tail=100 db-migrate backend
   ```

8. For future code updates, pull the repository and rebuild:

   ```bash
   git pull origin main
   docker compose up -d --build
   ```

The master credentials in `backend/.env.bootstrap` are supplied only to the one-shot migration container. The backend receives only `backend/.env` and uses `karobar_app` with IAM authentication. Never commit either environment file, passwords, AWS keys, or private keys.

For the RDS IAM policy ARN, use:

```text
arn:aws:rds-db:ap-southeast-2:ACCOUNT_ID:dbuser:DBI_RESOURCE_ID/karobar_app
```

Get `DBI_RESOURCE_ID` from RDS → Databases → instance → Configuration. See [Database/README.md](Database/README.md) for full setup and troubleshooting.
