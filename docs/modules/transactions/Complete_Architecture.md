# Transactions — Complete Architecture

## Implementation
constants.js defines states; service.js owns transactional workflows; orders.js, expenses.js and transactions.js expose APIs. Both SALE and EXPENSE use business_transactions (ADR-003). SALE creation validates and snapshots lines/customer, hashes idempotency requests, locks products in deterministic order and decrements stock atomically. Digital methods require active receiving account and proof, remain PENDING/UNPAID until OWNER/focal approval. Cancellation requires reason and restores tracked stock once. EXPENSE supports fixed categories and mark-paid/cancel transitions.

## Integration rules
- Preserve the modular-monolith boundary; do not introduce an independent service unless an architecture decision approves it.
- Use parameterized SQL and the shared platform database helpers.
- Validate all untrusted input at the API boundary.
- Keep authorization in backend middleware/services; frontend checks are usability only.
- Keep secrets, tokens, private keys, and presigned URLs out of source control and logs.

## Change checklist
When this module changes, update this architecture document, its abstract, its tests document, and any affected API/phase/ADR documentation in the same pull request.
