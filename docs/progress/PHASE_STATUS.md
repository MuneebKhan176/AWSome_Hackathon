# Phase status (authoritative)

| Phase | Name | Status | Commit |
|---|---|---|---|
| 01 | Repository contract | CODE COMPLETE — run local Compose check | _pending_ |
| 02 | Tenant foundation + master data | CODE COMPLETE — run RDS migration + backup check | _pending_ |
| 03 | Orders, purchasing, receiving, inventory | NOT STARTED | |
| 04 | Financial ledger, expenses, payments | NOT STARTED | |
| 05 | Customer care, CRM, supplier bills, analytics | NOT STARTED | |
| 06 | People, teams, shifts, tasks | NOT STARTED | |
| 07 | Approvals, outbox, notifications, automation | NOT STARTED | |
| 08 | Realtime | NOT STARTED | |
| 09 | Files, receipts, OCR | NOT STARTED | |
| 10 | EC2 deployment, CI/CD, operations | NOT STARTED | |

Mark a phase COMPLETE only when every exit criterion in its `docs/phases/PHASE-NN.md` is ticked, and record the commit SHA.

**Exact next task:** (1) commit Phases 01-02; (2) run the RDS migration and tick the remaining Phase 01/02 boxes; (3) start Phase 03 with `Database/007_operations.sql` (orders, order_items, purchase_orders, purchase_order_items, goods_receipts, goods_receipt_items, inventory_movements, inventory_balances, sales_returns, sales_return_items, idempotency_records).
