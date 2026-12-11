# Media Storage — Complete Architecture

## Implementation
platform/storage/s3.js owns S3 client, key generation, tenant validation and presigning; routes.js exposes POST /api/files/presign-upload, POST /api/files/upload, GET /api/files/presign-view and POST /api/files/presign-views. Frontend api.js uploads via presigned PUT with proxy fallback. Live Chat has a separate conversation-scoped media flow. Bucket stays private; EC2 should use instance profile. Standard route declares 10 MiB upload metadata and 11 MiB proxy limit; chat supports 25 MiB. Verify purpose-specific MIME constraints in source before changing.

## Integration rules
- Preserve the modular-monolith boundary; do not introduce an independent service unless an architecture decision approves it.
- Use parameterized SQL and the shared platform database helpers.
- Validate all untrusted input at the API boundary.
- Keep authorization in backend middleware/services; frontend checks are usability only.
- Keep secrets, tokens, private keys, and presigned URLs out of source control and logs.

## Change checklist
When this module changes, update this architecture document, its abstract, its tests document, and any affected API/phase/ADR documentation in the same pull request.
