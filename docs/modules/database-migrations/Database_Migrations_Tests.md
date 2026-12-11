# Database Migrations — Tests

## Existing coverage and commands
Existing: backend/test/tenant-isolation.test.js, transactions.test.js, dashboards.test.js; Database/test-connection.js. Run node Database/test-connection.js and node Database/migrate.js; DB suite from backend: RUN_DB_TESTS=1 node --env-file=.env --test test/tenant-isolation.test.js test/transactions.test.js test/dashboards.test.js. Cover clean/repeat/concurrent migration, checksum drift, rollback, composite tenant FKs, TLS and reader SELECT-only permissions.

## Test discipline
- Distinguish tests that currently exist from recommended scenarios that are not yet automated.
- Use disposable local/staging data for database integration tests.
- Never run destructive test setup against production RDS.
- Record command, environment, result, and any skipped integration checks when changing this module.
