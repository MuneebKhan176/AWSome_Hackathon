# Karobar, Redefined

AWSome Build Hackathon 1.0 (GIKI). React + Tailwind frontend, Node/Express API, PostgreSQL 17 on a **standard Amazon RDS for PostgreSQL DB instance**.

## Setup (Node.js 20.6+)

1. Install dependencies from the repository root:
   `npm install`
2. Copy `backend/.env.example` to `backend/.env`.
3. Set `JWT_SECRET` (generate with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`).
4. Set `DB_HOST` to the endpoint of the **current standard RDS DB instance** shown under RDS → Databases → `database-hackathon` → Connectivity & security. Do not use the old Aurora cluster endpoint.
5. Download the RDS CA bundle:
   `curl -o Database/global-bundle.pem https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem`
6. Configure RDS networking: keep Public access **No**; allow inbound TCP 5432 on the RDS security group **from the EC2 instance security group only**. EC2 and RDS must use the same VPC.
7. For the one-time schema setup, temporarily set `DB_USER=postgres` and `DB_PASSWORD` to the RDS master password in `backend/.env`, then run:
   `npm run db:migrate`
8. The migration creates the least-privilege `karobar_app` login and grants it `rds_iam` when that AWS role is available.
9. For application runtime, restore `DB_USER=karobar_app` and clear `DB_PASSWORD=`. The EC2 instance profile must have `rds-db:connect` permission for the RDS DB instance resource ID and database user `karobar_app`. See [Database/README.md](Database/README.md).
10. Run `npm run db:test` from the repository root. On EC2, this tests the IAM-authenticated app user. Run migrations separately with the master user.

**Important:** Never use the RDS master user in the running API. Never commit `backend/.env`, AWS credentials, passwords, or private keys. The repository ignores `.env` files and `*.pem` files.

## Run locally

```bash
npm run backend     # http://localhost:5000
npm run frontend    # http://localhost:5173
```

The production network design is Internet → EC2 (Node/Express behind Nginx) → private RDS PostgreSQL over TCP 5432. Do not expose PostgreSQL or the Node application port directly to the public internet.

## API

| Method | Path | Body |
|---|---|---|
| POST | /api/auth/signup | name, email, password |
| POST | /api/auth/login | email, password |
| GET | /api/auth/me | Bearer token |

## Database notes

- This project targets **standard Amazon RDS for PostgreSQL**, not an Aurora cluster endpoint.
- PostgreSQL TLS certificate verification is enabled; keep `DB_SSL=true`.
- The app uses a connection pool and requests a fresh IAM authentication token for each new connection when `DB_PASSWORD` is empty.
- Apply new schema changes as numbered, re-runnable SQL files in `Database/`.


## Docker deployment (EC2 + Amazon RDS)

The production deployment uses two separate containers: Nginx serves the built frontend and reverse-proxies `/api/` to the Express backend. PostgreSQL remains on Amazon RDS; there is no database container.

1. On the EC2 host, clone the repository and enter its root directory.
2. Create the runtime environment file: `cp backend/.env.example backend/.env`. Set `JWT_SECRET` to a random value of at least 32 characters, and set `DB_HOST` to the RDS instance endpoint. Keep `DB_USER=karobar_app`, `DB_PASSWORD=`, `DB_SSL=true`, and `DB_SSL_CA=Database/global-bundle.pem` for IAM database authentication.
3. Download the RDS CA bundle on the EC2 host:
   `curl -o Database/global-bundle.pem https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem`
4. Ensure the EC2 instance profile allows `rds-db:connect` for the RDS DB resource ID and `karobar_app`. The RDS security group must allow TCP 5432 from the EC2 instance security group. Keep RDS private.
5. Build and start both application containers:
   `docker compose up -d --build`
6. Check container status and backend logs:
   `docker compose ps`
   `docker compose logs -f backend`
7. To deploy later code changes:
   `git pull`
   `docker compose up -d --build`

Open the EC2 public address over HTTP on port 80. Only the frontend publishes a host port; the backend is reachable by the frontend over the private Compose network. Do not open ports 5000 or 5432 to the public internet.

**IAM credentials note:** the backend container obtains the EC2 instance role credentials through the instance metadata service. If the container cannot obtain credentials, check the EC2 instance metadata options; with IMDSv2, the metadata response hop limit may need to be set to 2 for container access. Never place AWS access keys or the RDS master password in the runtime environment file.
