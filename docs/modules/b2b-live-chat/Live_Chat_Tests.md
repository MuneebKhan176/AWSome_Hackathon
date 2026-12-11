# Live Chat — Tests

## Existing coverage and commands
No dedicated Live Chat automated test file currently exists. Run npm test -w backend and npm run build -w frontend. Add service/route tests for role and participant isolation, same-business rejection, message ordering/read markers, deactivated owner access, MIME/size/key validation, and S3 presigned media access.

## Test discipline
- Distinguish tests that currently exist from recommended scenarios that are not yet automated.
- Use disposable local/staging data for database integration tests.
- Never run destructive test setup against production RDS.
- Record command, environment, result, and any skipped integration checks when changing this module.
