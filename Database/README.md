# Database setup — standard Amazon RDS for PostgreSQL

This project connects to a **standard RDS PostgreSQL DB instance** (for example, `database-hackathon`), not an Aurora cluster endpoint. The RDS instance can still use IAM database authentication.

## 1. RDS instance requirements

- Engine: PostgreSQL 17.x.
- Region: `ap-southeast-2`.
- Database: `postgres` (or update `DB_NAME`).
- Port: `5432`.
- IAM DB authentication: enabled.
- Public access: **No**.
- Storage encryption and automated backups: enabled.
- RDS security group inbound: TCP 5432 with the **EC2 security group as source**, not a public CIDR.
- EC2 and RDS must be in the same VPC (or have explicitly configured private routing).

Use the endpoint from RDS → Databases → your DB instance → Connectivity & security. The endpoint is not the old Aurora cluster endpoint. Do not put an endpoint, password, or account-specific secret in source control.

## 2. TLS certificate

From the repository root, download the AWS RDS CA bundle:

```bash
curl -o Database/global-bundle.pem https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem
```

Keep `DB_SSL=true`. The connection pool verifies the server certificate using this CA bundle.

## 3. One-time schema migration

The migration runner connects using the credentials in `backend/.env`. For the initial migration only, configure:

```dotenv
DB_HOST=YOUR_RDS_INSTANCE_ENDPOINT
DB_PORT=5432
DB_NAME=postgres
DB_USER=postgres
DB_PASSWORD=YOUR_RDS_MASTER_PASSWORD
DB_SSL=true
DB_SSL_CA=Database/global-bundle.pem
```

Then run from the repository root:

```bash
npm run db:migrate
```

The numbered SQL files create the initial users table and email index, then create the `karobar_app` login and grant it the required table privileges and the AWS `rds_iam` role (when available). Keep the master password out of source control and do not use the master account for application traffic.

## 4. Runtime IAM authentication

After migration, change `backend/.env` to:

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

Attach an EC2 instance profile to the application instance. Its IAM policy must allow `rds-db:connect` on the DB-user ARN for this **DB instance resource ID** and the PostgreSQL role `karobar_app`.

The resource ARN format is:

```text
arn:aws:rds-db:ap-southeast-2:ACCOUNT_ID:dbuser:DBI_RESOURCE_ID/karobar_app
```

Find the DB instance resource ID in RDS → Databases → your DB instance → Configuration (it is different from the endpoint and DB identifier). Do not use the Aurora cluster resource ID. The IAM policy action is `rds-db:connect`, not `rds:Connect`.

Example least-privilege policy (replace both placeholders before attaching it):

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "ConnectAsKarobarApp",
      "Effect": "Allow",
      "Action": "rds-db:connect",
      "Resource": "arn:aws:rds-db:ap-southeast-2:ACCOUNT_ID:dbuser:DBI_RESOURCE_ID/karobar_app"
    }
  ]
}
```

The EC2 instance profile supplies AWS credentials automatically; do not store AWS access keys in `.env`. For local development, IAM authentication also requires local AWS credentials with the same permission and network reachability to the private RDS instance. Prefer running the database connectivity test from EC2.

## 5. Test

With the runtime `karobar_app` IAM settings active, run from the repository root on EC2:

```bash
npm run db:test
```

The command should print the PostgreSQL server version. A timeout usually indicates a VPC/security-group/routing issue; password authentication failures usually indicate a DB username/password or IAM token/permission issue; certificate errors usually indicate a missing or incorrect CA bundle.

## 6. Migration conventions

- Add schema changes as new, numbered, re-runnable `.sql` files.
- Run migrations with the administrative master account, not `karobar_app`.
- Keep the application role least-privileged; grant only the operations required by the API.
- Never commit `.env`, AWS credentials, RDS passwords, or private keys.
