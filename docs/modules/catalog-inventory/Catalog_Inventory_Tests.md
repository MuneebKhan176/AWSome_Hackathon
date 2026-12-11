# Catalog Inventory — Tests

## Existing coverage and commands
Existing: backend/test/decimal.test.js, tenant-isolation.test.js, transactions.test.js, validate.test.js. Run npm test -w backend; DB checks: RUN_DB_TESTS=1 node --env-file=.env --test test/tenant-isolation.test.js test/transactions.test.js from backend. Cover precision, invalid references, stock adjustment, oversell conflict, concurrent orders, idempotent replay and once-only cancellation restore.

## Test discipline
- Distinguish tests that currently exist from recommended scenarios that are not yet automated.
- Use disposable local/staging data for database integration tests.
- Never run destructive test setup against production RDS.
- Record command, environment, result, and any skipped integration checks when changing this module.
