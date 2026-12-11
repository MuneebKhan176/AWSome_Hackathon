# Customer Support — Complete Architecture

## Implementation
customer-routes.js and business-routes.js call service.js; policy.js normalizes/chunks policy text. Customer targets must be owned orders or active public stores. Main API calls Support Agent using SUPPORT_AGENT_INTERNAL_TOKEN, persists customer/AI/business messages, and applies backend-controlled escalation thresholds. Business inbox is tenant-scoped; replies set IN_PROGRESS and resolution sets RESOLVED. WebSocket events notify business clients; PostgreSQL remains source of truth. Migrations 014 and 015 provide support schema/policy data.

## Integration rules
- Preserve the modular-monolith boundary; do not introduce an independent service unless an architecture decision approves it.
- Use parameterized SQL and the shared platform database helpers.
- Validate all untrusted input at the API boundary.
- Keep authorization in backend middleware/services; frontend checks are usability only.
- Keep secrets, tokens, private keys, and presigned URLs out of source control and logs.

## Change checklist
When this module changes, update this architecture document, its abstract, its tests document, and any affected API/phase/ADR documentation in the same pull request.
