# Authentication System

## Files
- `routes.js`: signup, login, and current-user routes.
- `controller.js`: PostgreSQL queries, password hashing, and JWT creation.
- `validators.js`: request validation and email normalization.
- `middleware.js`: verifies Bearer JWTs.

## Database
- Uses the shared pool from `../../Database/db.js`; do not create a separate connection.
- Targets the standard RDS PostgreSQL instance configured in `backend/.env`.
- Required table: `users(id, name, email, password_hash, created_at)`.
- Signup requires `INSERT`; login and `/me` require `SELECT`.
- Runtime role is `karobar_app`, authenticated with RDS IAM on EC2. It needs `rds_iam`, the EC2 role's `rds-db:connect` permission, and the table grants in `Database/003_app_user.sql`.

## API
- `POST /api/auth/signup` — JSON: `name, email, password`.
- `POST /api/auth/login` — JSON: `email, password`.
- `GET /api/auth/me` — header: `Authorization: Bearer <token>`.

Signup/login return `{ user: { id, name, email }, token }`. The `/me` route returns `{ user }`.

## Rules for changes
- Keep SQL parameterized and use the shared database pool.
- Keep email normalization and the case-insensitive unique index aligned.
- If auth needs new columns or SQL operations, add a numbered migration and update the app-role grants.
- Never use the RDS master account in the running API.
- Keep `.env`, passwords, AWS keys, and private keys out of Git.
- `JWT_SECRET` must be set (32+ characters); tokens use HS256.
