# Authentication — Tests

## Existing coverage and commands
No dedicated auth test file currently exists. Run npm test -w backend and manually verify signup → login → /api/auth/me using a disposable database. Add automated tests for duplicate signup, wrong password, invalid/expired JWT, role separation, and subject mapping.

## Test discipline
- Distinguish tests that currently exist from recommended scenarios that are not yet automated.
- Use disposable local/staging data for database integration tests.
- Never run destructive test setup against production RDS.
- Record command, environment, result, and any skipped integration checks when changing this module.
