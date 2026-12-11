# Authentication — Complete Architecture

## Implementation
Auth routes/controllers/middleware/validators issue and verify HS256 JWTs. The verified users.id subject is exposed to downstream middleware. BUSINESS and CUSTOMER account roles are separated by the tenancy layer. Mounted at /api/auth. Configure JWT_SECRET privately; never expose it to the browser or logs.

## Integration rules
- Preserve the modular-monolith boundary; do not introduce an independent service unless an architecture decision approves it.
- Use parameterized SQL and the shared platform database helpers.
- Validate all untrusted input at the API boundary.
- Keep authorization in backend middleware/services; frontend checks are usability only.
- Keep secrets, tokens, private keys, and presigned URLs out of source control and logs.

## Change checklist
When this module changes, update this architecture document, its abstract, its tests document, and any affected API/phase/ADR documentation in the same pull request.
