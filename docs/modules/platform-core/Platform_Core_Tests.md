# Platform Core — Tests

## Existing coverage and commands
Existing: backend/test/env.test.js, validate.test.js, decimal.test.js, api-validation.test.js, tenant-isolation.test.js. Run npm test -w backend. Verify env fail-fast, request IDs, CORS, strict parsing, error normalization, transaction rollback/release, atomic audit, readiness/liveness and graceful shutdown.

## Test discipline
- Distinguish tests that currently exist from recommended scenarios that are not yet automated.
- Use disposable local/staging data for database integration tests.
- Never run destructive test setup against production RDS.
- Record command, environment, result, and any skipped integration checks when changing this module.
