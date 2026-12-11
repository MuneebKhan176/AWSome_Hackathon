# Platform Core — Complete Architecture

## Implementation
app.js installs request context, CORS, JSON parser, health, existing auth, business routes, 404 and centralized errors. Platform folders: database, tenancy, http, audit, health, math, observability, storage, realtime. Use withTenant for business operations and withUser for customer/user operations. Audit writes should share the business transaction. Money/quantity calculations use decimal strings and BigInt fixed point. Health endpoints are /api/health and /api/health/ready.

## Integration rules
- Preserve the modular-monolith boundary; do not introduce an independent service unless an architecture decision approves it.
- Use parameterized SQL and the shared platform database helpers.
- Validate all untrusted input at the API boundary.
- Keep authorization in backend middleware/services; frontend checks are usability only.
- Keep secrets, tokens, private keys, and presigned URLs out of source control and logs.

## Change checklist
When this module changes, update this architecture document, its abstract, its tests document, and any affected API/phase/ADR documentation in the same pull request.
