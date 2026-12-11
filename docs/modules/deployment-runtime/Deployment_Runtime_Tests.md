# Deployment Runtime — Tests

## Existing coverage and commands
Existing checks: .github/workflows/validate.yml, Phase 01 startup/health/SIGTERM records, root README deployment commands. Run docker compose config, docker compose up -d --build, docker compose ps -a, docker compose logs --tail=150 db-migrate db-support-user-init backend support-agent frontend, curl -fsS http://127.0.0.1/api/health. Verify no public 5000/5432/7100, RDS private, S3 private, env secrets untracked, migration idempotency. Worker/email deployment is not tested because worker is absent from root Compose.

## Test discipline
- Distinguish tests that currently exist from recommended scenarios that are not yet automated.
- Use disposable local/staging data for database integration tests.
- Never run destructive test setup against production RDS.
- Record command, environment, result, and any skipped integration checks when changing this module.
