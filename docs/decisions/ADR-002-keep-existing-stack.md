# ADR-002: Keep the existing JavaScript + pg + numbered-SQL stack

Status: Accepted (Phases 01-02). Deviates from the blueprint's TypeScript/Prisma suggestion, which the blueprint itself permits ("do not change an existing working stack only to match this list").

**Context.** The repository already ships a working Express 5 API in CommonJS JavaScript, a shared `pg` pool with PostgreSQL password authentication, and numbered SQL migrations. Auth is a local HS256 JWT over a `users` table, not an external JWKS provider.

**Decisions.**
1. Stay on JavaScript, `pg` and raw parameterised SQL. No TypeScript or Prisma migration during the hackathon.
2. Migrations stay in `Database/NNN_name.sql`. `migrate.js` now records applied files in `schema_migrations` with checksums, runs each file once in a transaction, and takes an advisory lock. Files 001-003 are re-runnable and get adopted automatically.
3. By project decision, the API, worker and migrations all use the single RDS master username/password from `backend/.env`. No separate application login or IAM DB authentication is used. This is a deliberate security trade-off: master privileges can bypass RLS, so application authorization and tenant filters remain mandatory.
4. Keep the existing auth unchanged. `app_users.auth_subject` = JWT `sub` = `users.id`. `AUTH_ISSUER/AUDIENCE/JWKS_URL` are reserved env placeholders for a future IdP.
5. Business context is selected with the `X-Business-Id` header and proven server-side from memberships.
6. Validation is a small in-repo helper (`platform/http/validate.js`) instead of Zod, to avoid new dependencies; money/quantities are validated and passed as decimal strings.
7. `units_of_measure.decimal_places` is limited to 0-3 (blueprint says 0-4) because stock quantities are `NUMERIC(18,3)`.

**Consequences.** Revisit TypeScript/Prisma only via a new ADR. Later phases add numbered SQL files. Do not create a second PostgreSQL login role.
