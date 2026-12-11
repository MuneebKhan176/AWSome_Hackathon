# Frontend — Complete Architecture

## Implementation
main.jsx is entry; api.js is shared API/upload client; ui.jsx shared UI; txUtils.js transaction formatting/idempotency; Dashboard and feature pages implement business workflows; CustomerDashboard and BusinessProfilePage implement customer flows; CustomerSupportPanel/OrganizationSupport and LiveChat cover communication. Vite builds static assets; Nginx serves and proxies API. Business requests include JWT and X-Business-Id; customer requests use CUSTOMER account context. UI visibility is never a substitute for backend authorization.

## Integration rules
- Preserve the modular-monolith boundary; do not introduce an independent service unless an architecture decision approves it.
- Use parameterized SQL and the shared platform database helpers.
- Validate all untrusted input at the API boundary.
- Keep authorization in backend middleware/services; frontend checks are usability only.
- Keep secrets, tokens, private keys, and presigned URLs out of source control and logs.

## Change checklist
When this module changes, update this architecture document, its abstract, its tests document, and any affected API/phase/ADR documentation in the same pull request.
