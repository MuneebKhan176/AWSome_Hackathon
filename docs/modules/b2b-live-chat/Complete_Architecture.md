# Live Chat — Complete Architecture

## Implementation
Live Chat/routes.js and service.js are mounted at /api/live-chat behind tenant middleware and requireRole(OWNER). Service rechecks both active owner memberships, active businesses, participant identity and conversation access. SQL lives in Live Chat/schema.sql and Database/013_live_chat.sql; UI in Live Chat/frontend/LiveChat.jsx. Messages poll every four seconds. Private S3 media supports JPEG/PNG/WebP/MP4/WebM/MOV up to 25 MB with 300-second presigned URLs. No separate process or socket service is used.

## Integration rules
- Preserve the modular-monolith boundary; do not introduce an independent service unless an architecture decision approves it.
- Use parameterized SQL and the shared platform database helpers.
- Validate all untrusted input at the API boundary.
- Keep authorization in backend middleware/services; frontend checks are usability only.
- Keep secrets, tokens, private keys, and presigned URLs out of source control and logs.

## Change checklist
When this module changes, update this architecture document, its abstract, its tests document, and any affected API/phase/ADR documentation in the same pull request.
