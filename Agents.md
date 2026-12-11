# Project handoff

## Built
- Landing page with sample track preview (not a working business feature)
- Signup, login, JWT session, and welcome dashboard
- `backend/Authentication_System/`: auth routes, controller, validators, and JWT middleware
- `Database/`: shared PostgreSQL pool, IAM auth, migration runner, numbered SQL files
- Frontend: React 19, Vite, Tailwind 4, hash routing; `/api` proxies to port 5000

## Not built / not verified
- Business features (Orders, Customers, Growth, Team)
- Password reset and integration tests
- Live RDS connectivity and end-to-end auth are not yet verified

## Coding rules
- Auth uses the shared pool in `Database/db.js` and the `users` table.
- Runtime DB identity is `karobar_app` with RDS IAM; never use the master user in the API.
- Current auth needs `SELECT` and `INSERT` on `users`. Add a numbered migration and matching least-privilege grants if this changes.
- Use parameterized SQL and validate all server inputs.
- Keep email normalization consistent with the case-insensitive unique index.
- Never commit `.env`, AWS credentials, database passwords, or private keys.
- Hackathon: use clearly labelled sample data; a person approves risky actions.

See [README.md](README.md) for setup and [backend/Authentication_System/README.md](backend/Authentication_System/README.md) for the auth contract.
