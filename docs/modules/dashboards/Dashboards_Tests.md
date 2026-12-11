# Dashboards — Tests

## Existing coverage and commands
Existing: backend/test/dashboards.test.js, api-validation.test.js. Run npm test -w backend; DB check from backend: RUN_DB_TESTS=1 node --env-file=.env --test test/dashboards.test.js; build UI with npm run build -w frontend. Cover date bounds, timezone edges, branch scope, role gates, zero days, incomplete costs and wallet approval totals.

## Test discipline
- Distinguish tests that currently exist from recommended scenarios that are not yet automated.
- Use disposable local/staging data for database integration tests.
- Never run destructive test setup against production RDS.
- Record command, environment, result, and any skipped integration checks when changing this module.
