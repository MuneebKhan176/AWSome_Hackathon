# Phase status (authoritative)

Follows the **Reduced MVP Implementation Roadmap** (14 SQL tables total: 13 Phase 02 tables + `business_transactions`, ADR-003).

| Phase | Name | Status | Commit |
|---|---|---|---|
| 01 | Repository contract | CODE COMPLETE — run local Compose check | _pending_ |
| 02 | Tenant foundation + master data (13 tables) | CODE COMPLETE — run RDS migration + backup check | _pending_ |
| 03 | Orders + expenses (`business_transactions`) + validation hardening | CODE COMPLETE — run DB migration + DB integration tests | _pending_ |
| 04 | Simple stock (`products.current_stock`) | CODE COMPLETE — run DB migration + DB integration tests | _pending_ |
| 05 | Three dashboards (Spendings, Orders, Earnings) | NOT STARTED | |
| 06 | Business directory + QR | NOT STARTED | |
| 07 | Order emails (EC2 worker -> SQS + DLQ -> Lambda -> SES) | NOT STARTED | |
| 08 | Files (Private S3 for QR PNGs & expense receipts) | NOT STARTED | |
| 09 | Dynamic UI + CloudWatch monitoring | NOT STARTED | |
| 10 | Verify + deploy on EC2 | NOT STARTED | |

Mark a phase COMPLETE only when every exit criterion in its `docs/phases/PHASE-NN.md` is ticked, and record the commit SHA.

**Exact next task:** (1) run `Database/migrate.js` on local/RDS PostgreSQL to apply `008_business_transactions.sql` and `009_products_current_stock.sql`; (2) run `RUN_DB_TESTS=1` for `test/tenant-isolation.test.js` and `test/transactions.test.js`; (3) start Phase 05 (Three dashboards: Spendings, Orders, and Earnings aggregate SQL endpoints + charts).
