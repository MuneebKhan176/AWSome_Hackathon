# Frontend — Tests

## Existing coverage and commands
Current documented automated check is npm run build -w frontend; no dedicated component/E2E test runner is listed. Verify build and add React Testing Library/Playwright coverage for auth, role separation, tenant switching, order lifecycle, decimal formatting, digital payment proof, uploads, marketplace, support and chat.

## Test discipline
- Distinguish tests that currently exist from recommended scenarios that are not yet automated.
- Use disposable local/staging data for database integration tests.
- Never run destructive test setup against production RDS.
- Record command, environment, result, and any skipped integration checks when changing this module.
