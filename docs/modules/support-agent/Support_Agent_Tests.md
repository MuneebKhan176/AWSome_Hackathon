# Support Agent — Tests

## Existing coverage and commands
Existing: support-agent/test/agent.test.js. Run cd support-agent && node --test test/*.test.js (or npm test if script exists). Cover internal token, policy isolation, empty evidence, lexical fallback, Gemini timeout/malformed response, verified order context and read-only DB privileges.

## Test discipline
- Distinguish tests that currently exist from recommended scenarios that are not yet automated.
- Use disposable local/staging data for database integration tests.
- Never run destructive test setup against production RDS.
- Record command, environment, result, and any skipped integration checks when changing this module.
