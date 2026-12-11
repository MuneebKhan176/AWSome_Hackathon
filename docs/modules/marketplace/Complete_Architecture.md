# Marketplace — Complete Architecture

## Implementation
marketplace/routes.js and service.js expose customer/public discovery. CUSTOMER authentication is distinct from BUSINESS tenancy. Public discovery must filter active businesses with public_profile_enabled enabled. Customer order/support lookups must prove customer_user_id ownership. Frontend screens are CustomerDashboard and BusinessProfilePage. Never accept client-supplied customer IDs as authorization.

## Integration rules
- Preserve the modular-monolith boundary; do not introduce an independent service unless an architecture decision approves it.
- Use parameterized SQL and the shared platform database helpers.
- Validate all untrusted input at the API boundary.
- Keep authorization in backend middleware/services; frontend checks are usability only.
- Keep secrets, tokens, private keys, and presigned URLs out of source control and logs.

## Change checklist
When this module changes, update this architecture document, its abstract, its tests document, and any affected API/phase/ADR documentation in the same pull request.
