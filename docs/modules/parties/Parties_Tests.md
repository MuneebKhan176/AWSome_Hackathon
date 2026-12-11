# Parties — Tests

## Existing coverage and commands
No dedicated parties.test.js exists. Shared coverage: backend/test/tenant-isolation.test.js and api-validation.test.js. Run npm test -w backend and DB tenant-isolation test. Cover foreign-tenant IDs, role checks, phone/language validation, pagination and immutable transaction snapshots.

## Test discipline
- Distinguish tests that currently exist from recommended scenarios that are not yet automated.
- Use disposable local/staging data for database integration tests.
- Never run destructive test setup against production RDS.
- Record command, environment, result, and any skipped integration checks when changing this module.
