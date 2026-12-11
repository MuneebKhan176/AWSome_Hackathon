# Business Tenancy — Complete Architecture

## Implementation
JWT verification is followed by auth-subject-to-app_users mapping, UUID validation of X-Business-Id, active membership lookup, active business check, and req.ctx construction. requireRole gates OWNER/MANAGER/CASHIER/STAFF. Business bootstrap creates OWNER membership, settings, MAIN branch, MAIN-FLOOR stock location, and default units. Data uses businesses, business_branches, app_users, business_memberships, business_settings. Master DB credentials may bypass RLS, so explicit authorization and business_id predicates are mandatory.

## Integration rules
- Preserve the modular-monolith boundary; do not introduce an independent service unless an architecture decision approves it.
- Use parameterized SQL and the shared platform database helpers.
- Validate all untrusted input at the API boundary.
- Keep authorization in backend middleware/services; frontend checks are usability only.
- Keep secrets, tokens, private keys, and presigned URLs out of source control and logs.

## Change checklist
When this module changes, update this architecture document, its abstract, its tests document, and any affected API/phase/ADR documentation in the same pull request.
