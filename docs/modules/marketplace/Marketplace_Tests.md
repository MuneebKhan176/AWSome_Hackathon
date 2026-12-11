# Marketplace — Tests

## Existing coverage and commands
No dedicated marketplace.test.js is currently listed. Shared checks: npm test -w backend and npm run build -w frontend. Add tests for account-role isolation, hidden/inactive business exclusion, public product fields, customer order ownership, invalid slugs/pagination and empty/error UI states.

## Test discipline
- Distinguish tests that currently exist from recommended scenarios that are not yet automated.
- Use disposable local/staging data for database integration tests.
- Never run destructive test setup against production RDS.
- Record command, environment, result, and any skipped integration checks when changing this module.
