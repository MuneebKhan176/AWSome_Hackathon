# Dashboards — Complete Architecture

## Implementation
routes.js validates filters and service.js queries business_transactions/products with tenant and optional branch scope. Endpoints: /api/dashboards/spendings, orders, earnings, wallets. Dates use business timezone (Asia/Karachi default), zero-filled daily ranges and equal previous-period comparison. Earnings are explicitly estimates and flag incomplete cost. Frontend uses interactive SVG charts, filters, comparisons and drill-through.

## Integration rules
- Preserve the modular-monolith boundary; do not introduce an independent service unless an architecture decision approves it.
- Use parameterized SQL and the shared platform database helpers.
- Validate all untrusted input at the API boundary.
- Keep authorization in backend middleware/services; frontend checks are usability only.
- Keep secrets, tokens, private keys, and presigned URLs out of source control and logs.

## Change checklist
When this module changes, update this architecture document, its abstract, its tests document, and any affected API/phase/ADR documentation in the same pull request.
