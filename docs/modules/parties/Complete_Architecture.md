# Parties — Complete Architecture

## Implementation
customers.js and suppliers.js expose tenant-scoped list/create/read/update routes backed by customers and suppliers tables. Customer writes permit OWNER/MANAGER/CASHIER; supplier writes permit OWNER/MANAGER. Phone validation requires at least five digits; customer preferred_language is format-validated. Transactions may snapshot customer facts so historical receipts do not change after profile edits.

## Integration rules
- Preserve the modular-monolith boundary; do not introduce an independent service unless an architecture decision approves it.
- Use parameterized SQL and the shared platform database helpers.
- Validate all untrusted input at the API boundary.
- Keep authorization in backend middleware/services; frontend checks are usability only.
- Keep secrets, tokens, private keys, and presigned URLs out of source control and logs.

## Change checklist
When this module changes, update this architecture document, its abstract, its tests document, and any affected API/phase/ADR documentation in the same pull request.
