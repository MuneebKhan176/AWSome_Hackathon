# Catalog Inventory — Complete Architecture

## Implementation
categories.js, units.js, products.js, stock-locations.js map to product_categories, units_of_measure, products, product_price_history, stock_locations. Unit precision is 0–3 decimal places. current_stock is created as opening stock but cannot be overwritten through PATCH. Stock adjustment supports ADD/SUBTRACT/SET with reason and audit. Transactions lock products deterministically and decrement/restore stock atomically. Negative stock follows business_settings policy. Money and quantities use BigInt fixed point.

## Integration rules
- Preserve the modular-monolith boundary; do not introduce an independent service unless an architecture decision approves it.
- Use parameterized SQL and the shared platform database helpers.
- Validate all untrusted input at the API boundary.
- Keep authorization in backend middleware/services; frontend checks are usability only.
- Keep secrets, tokens, private keys, and presigned URLs out of source control and logs.

## Change checklist
When this module changes, update this architecture document, its abstract, its tests document, and any affected API/phase/ADR documentation in the same pull request.
