# Media Storage — Tests

## Existing coverage and commands
No dedicated S3 test file is currently listed. Run npm test -w backend and npm run build -w frontend. Add AWS SDK mocks for purpose/MIME/size/role, tenant-prefix checks, magic bytes, batch deduplication, expiry, S3 errors, and Live Chat participant/key authorization. Optional disposable MinIO integration.

## Test discipline
- Distinguish tests that currently exist from recommended scenarios that are not yet automated.
- Use disposable local/staging data for database integration tests.
- Never run destructive test setup against production RDS.
- Record command, environment, result, and any skipped integration checks when changing this module.
