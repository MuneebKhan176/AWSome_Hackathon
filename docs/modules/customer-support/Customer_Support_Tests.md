# Customer Support — Tests

## Existing coverage and commands
Existing: backend/test/support-policy.test.js, tenant-isolation.test.js; run npm test -w backend. Add DB/API tests for customer ownership, business isolation, bot disabled, safe fallback, policy chunk replacement, escalation threshold/state, reply/resolve, and websocket authorization/reconnect.

## Test discipline
- Distinguish tests that currently exist from recommended scenarios that are not yet automated.
- Use disposable local/staging data for database integration tests.
- Never run destructive test setup against production RDS.
- Record command, environment, result, and any skipped integration checks when changing this module.
