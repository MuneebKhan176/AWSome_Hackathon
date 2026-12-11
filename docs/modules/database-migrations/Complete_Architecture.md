# Database Migrations — Complete Architecture

## Implementation
Database/db.js is shared pg pool; migrate.js applies numbered SQL files with schema_migrations checksums, advisory lock and per-file transactions. 001–002 legacy users; 004–007 tenant/catalogue/RLS; 008 combined transactions; 009 current stock; 010 S3/wallet metadata; 011–012 customer marketplace visibility; 013 Live Chat; 014 support center; 015 business policy bot. create-support-reader.js creates SELECT-only karobar_support_reader. Production RDS is private; local postgres-dev is disposable. ADR-003's 14-table count describes the reduced core before later feature tables.

## Integration rules
- Preserve the modular-monolith boundary; do not introduce an independent service unless an architecture decision approves it.
- Use parameterized SQL and the shared platform database helpers.
- Validate all untrusted input at the API boundary.
- Keep authorization in backend middleware/services; frontend checks are usability only.
- Keep secrets, tokens, private keys, and presigned URLs out of source control and logs.

## Change checklist
When this module changes, update this architecture document, its abstract, its tests document, and any affected API/phase/ADR documentation in the same pull request.
