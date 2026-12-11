# Business Tenancy — Tests

## Existing coverage and commands
Existing: backend/test/tenant-isolation.test.js, api-validation.test.js, validate.test.js. Run npm test -w backend; from backend run RUN_DB_TESTS=1 node --env-file=.env --test test/tenant-isolation.test.js. Verify cross-tenant denial, inactive membership denial, branch scoping, last-owner guard, bootstrap atomicity, composite FKs, and audit writes.

## Test discipline
- Distinguish tests that currently exist from recommended scenarios that are not yet automated.
- Use disposable local/staging data for database integration tests.
- Never run destructive test setup against production RDS.
- Record command, environment, result, and any skipped integration checks when changing this module.
