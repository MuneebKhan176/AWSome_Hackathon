# Phase status (authoritative)

Follows the **Reduced MVP Implementation Roadmap** (14 SQL tables total: 13 Phase 02 tables + `business_transactions`, ADR-003).

| Phase | Name | Status | Commit |
|---|---|---|---|
| 01 | Repository contract | CODE COMPLETE — run local Compose check | _pending_ |
| 02 | Tenant foundation + master data (13 tables) | CODE COMPLETE — run RDS migration + backup check | _pending_ |
| 03 | Orders + expenses (`business_transactions`) + validation hardening | CODE COMPLETE — run DB migration + DB integration tests | _pending_ |
| 04 | Simple stock (`products.current_stock`) | CODE COMPLETE — run DB migration + DB integration tests | _pending_ |
| 05 | Three dashboards (Spendings, Orders, Earnings) | CODE COMPLETE — run DB integration tests | _pending_ |
| 06 | S3 media, product images, wallets & payment approvals | CODE COMPLETE — apply migration `010`, configure S3 `.env` & test live DB | _pending_ |
| 07 | Order emails (EC2 worker -> SQS + DLQ -> Lambda -> SES) | NOT STARTED | |
| 08 | Business directory + QR | NOT STARTED | |
| 09 | Dynamic UI + CloudWatch monitoring | NOT STARTED | |
| 10 | Verify + deploy on EC2 | NOT STARTED | |

Mark a phase COMPLETE only when every exit criterion in its `docs/phases/PHASE-NN.md` is ticked, and record the commit SHA.

**Exact next task:** (1) configure `S3_BUCKET`, `S3_REGION`, and IAM role or `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY` in `backend/.env`; (2) run `Database/migrate.js` on local/RDS PostgreSQL to apply `008`–`010`; (3) run `RUN_DB_TESTS=1` for `tenant-isolation`, `transactions`, and `dashboards`; (4) proceed to Phase 07 (async order emails).
