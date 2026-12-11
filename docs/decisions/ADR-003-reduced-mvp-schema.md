# ADR-003: Reduced MVP Schema (14 SQL Tables Total)

Status: Accepted (Phase 03)

**Context.** Phase 02 established 13 tenant and master-data tables (`businesses`, `business_branches`, `app_users`, `business_memberships`, `business_settings`, `audit_logs`, `product_categories`, `units_of_measure`, `products`, `product_price_history`, `stock_locations`, `suppliers`, `customers`). The earlier Phase 03–09 plan proposed 11+ additional normalized tables (`orders`, `order_items`, `purchase_orders`, `purchase_order_items`, `goods_receipts`, `goods_receipt_items`, `inventory_movements`, `inventory_balances`, `sales_returns`, `sales_return_items`, `idempotency_records`, `expenses`, `outbox_events`, `file_assets`, etc.). For hackathon delivery on the existing EC2 + RDS deployment, the Reduced System Architecture & Data Blueprint consolidates transactional operations into a single table while preserving all 13 Phase 02 tables and all AWS services (S3, SQS + DLQ, Lambda, SES, CloudWatch).

**Decisions.**
1. **14 SQL tables total.** Preserve the 13 Phase 02 tables unchanged and add exactly one new SQL table: `business_transactions` (`Database/008_business_transactions.sql`).
2. **Combined `SALE` and `EXPENSE` rows.** `business_transactions` stores both customer orders (`type = 'SALE'`) with JSONB line-item and customer snapshots, and operating expenses (`type = 'EXPENSE'`) with fixed in-code categories.
3. **Inline idempotency & tracking columns.** `idempotency_key` + `request_hash` live on `business_transactions` (unique per `(business_id, idempotency_key)`) instead of a separate `idempotency_records` table; `public_tracking_token`, `email_status`, `qr_s3_key`, and `receipt_s3_key` live on the same row.
4. **Simple stock in Phase 04.** Stock is tracked via one additive column `products.current_stock` (added in Phase 04) rather than separate `inventory_movements` and `inventory_balances` tables.
5. **Exact BigInt decimal arithmetic.** All money (`NUMERIC(19,4)`) and quantity (`NUMERIC(18,3)`) calculations run through `backend/src/platform/math/decimal.js` using `BigInt` fixed-point math and never JavaScript floating-point `Number` arithmetic.
6. **Public profile & QR metadata in `business_settings.preferences`.** No extra settings or directory tables are added.

**Consequences.**
- Do not create `order_items`, `expenses`, `payments`, `payment_allocations`, `inventory_movements`, `outbox_events`, `notifications`, `file_assets`, `idempotency_records`, `leads`, `staff`, `shifts`, `journals`, or analytics tables during the MVP.
- Posted `business_transactions` rows are immutable to silent edits; state transitions occur only through explicit action endpoints (`/complete`, `/payment`, `/mark-paid`, `/cancel`) and write `audit_logs` in the same database transaction.
- Future double-entry accounting, purchase orders, and multi-warehouse ledger movements are explicitly deferred until after the MVP is stable.
