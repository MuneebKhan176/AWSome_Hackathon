# Deployment Runtime — Complete Architecture

## Implementation
Root Compose currently defines five services: db-migrate, db-support-user-init, support-agent, backend, frontend. Backend port 5000 and support-agent 7100 are internal; frontend publishes port 80. Migration gates backend; support-reader setup gates support-agent. Backend does not depend on support-agent health. Frontend waits for backend healthy. RDS remains private; S3 uses EC2 IAM role. Important discrepancy: worker.js exists but root production Compose currently has no worker service; Phase 07 SQS/DLQ/Lambda/SES email pipeline is NOT STARTED. Phases 08–10 remain planned.

## Integration rules
- Preserve the modular-monolith boundary; do not introduce an independent service unless an architecture decision approves it.
- Use parameterized SQL and the shared platform database helpers.
- Validate all untrusted input at the API boundary.
- Keep authorization in backend middleware/services; frontend checks are usability only.
- Keep secrets, tokens, private keys, and presigned URLs out of source control and logs.

## Change checklist
When this module changes, update this architecture document, its abstract, its tests document, and any affected API/phase/ADR documentation in the same pull request.
