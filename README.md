# Karobar, Redefined
AWSome Build Hackathon 1.0 (GIKI). React + Tailwind frontend, Node/Express API, PostgreSQL 17 on AWS RDS.

## Setup (Node 20.6+)
1. `npm install` (at the project root, installs everything)
2. Copy `backend/.env.example` to `backend/.env` and set `JWT_SECRET`
3. Download the RDS certificate:
   `curl -o Database/global-bundle.pem https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem`
4. AWS: run `aws configure`, enable IAM database authentication on the database, and allow your IP on port 5432 in its security group. Your IAM identity needs `rds-db:connect` for the DB user.
5. First migration: set `DB_PASSWORD` to the master password, then `npm run db:migrate`
6. For the app: set `DB_USER=karobar_app` and clear `DB_PASSWORD` (IAM auth)
7. `npm run db:test` should print PostgreSQL 17.x

## Run (two terminals)
    npm run backend     # http://localhost:5000
    npm run frontend    # http://localhost:5173

## API
| Method | Path | Body |
|---|---|---|
| POST | /api/auth/signup | name, email, password |
| POST | /api/auth/login | email, password |
| GET | /api/auth/me | Bearer token |

## Changes from the original AWS sample
- aws-sdk v2 (end of support) replaced with `@aws-sdk/rds-signer`
- A connection pool gets a fresh IAM token per connection
- TLS certificate is now verified (was `rejectUnauthorized: false`)

## AWS use
Amazon RDS for PostgreSQL / Aurora, with IAM database authentication.
