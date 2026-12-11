# Transactions — Tests

## Existing coverage and commands
Existing: backend/test/transactions.test.js, decimal.test.js, tenant-isolation.test.js, api-validation.test.js. Run npm test -w backend; DB checks from backend: RUN_DB_TESTS=1 node --env-file=.env --test test/transactions.test.js test/tenant-isolation.test.js. Cover exact arithmetic, idempotency replay/hash conflict, overselling, approval/rejection/resubmission, cancellation restore once, expense lifecycle and audit atomicity.

## Test discipline
- Distinguish tests that currently exist from recommended scenarios that are not yet automated.
- Use disposable local/staging data for database integration tests.
- Never run destructive test setup against production RDS.
- Record command, environment, result, and any skipped integration checks when changing this module.
