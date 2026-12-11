# Phase 06 — S3 Media, Product Images, Store Wallets & Screenshot Payment Approvals

Status: CODE COMPLETE · DB migration & live S3 integration check pending

Builds private S3-compatible media storage, product thumbnails, store wallet/bank accounts, mandatory screenshot-backed pending verification for digital orders, and the Wallet Receipts & Distribution analytics dashboard — while preserving **14 SQL tables total** (ADR-003, no extra tables).

## Database (`Database/010_phase6_s3_and_wallet_payments.sql`)
- `products.image_s3_key TEXT`: optional tenant-scoped S3 key for product images (`businesses/<business_id>/products/<yyyymm>/<uuid>.<ext>`).
- `business_transactions` additive payment verification columns:
  - `payment_account_id`, `payment_account_label`, `payment_account_provider`
  - `payment_proof_s3_key` (`businesses/<business_id>/payment-proofs/<yyyymm>/<uuid>.<ext>`)
  - `payment_approval_status` (`NOT_REQUIRED` | `PENDING_APPROVAL` | `APPROVED` | `REJECTED`)
  - `payment_approved_by` (FK to `app_users`), `payment_approved_at`, `payment_approval_note`
- Database `CHECK` constraints (`business_transactions_pending_approval_not_paid`, `business_transactions_wallet_approval_rule`, `business_transactions_expense_no_wallet_proof`) + partial index `business_transactions_wallet_idx`.

## Backend
- **S3 Platform (`backend/src/platform/storage/s3.js`, `routes.js`) & `env.js`**:
  - `POST /api/files/presign-upload`: validates purpose (`PRODUCT_IMAGE`, `PAYMENT_PROOF`, `EXPENSE_RECEIPT`), role, MIME type (`image/jpeg`, `image/png`, `image/webp`, plus `application/pdf` for `EXPENSE_RECEIPT`), and byte size (`S3_MAX_UPLOAD_MB`); returns tenant-isolated key + presigned `PUT` URL.
  - `POST /api/files/upload`: binary upload proxy fallback verifying binary magic bytes (`JPEG`, `PNG`, `WebP`, `PDF`) before uploading to S3.
  - `GET /api/files/presign-view?key=...` & `POST /api/files/presign-views`: enforces tenant prefix (`assertTenantKey`) and role checks (Cashiers/Staff cannot view `receipts/`), returning short-lived presigned `GET` URLs.
- **Store Wallets & Focal Persons (`backend/src/modules/businesses/`)**:
  - Stored inside `business_settings.preferences` (`payment_accounts` up to 20 accounts across `JAZZCASH`, `EASYPAISA`, `NAYAPAY`, `SADAPAY`, `BANK_ACCOUNT`, `RAST_ID`, `POS_CARD`, `OTHER`; `payment_focal_user_ids` active business member user IDs).
  - `GET/POST /api/business/payment-accounts`, `PATCH /api/business/payment-accounts/:accountId` (`OWNER` writes, duplicate `(provider, normalized account_number)` rejected with `409`).
  - `GET/PUT /api/business/payment-focals` (`OWNER` assigns active members; removing/suspending a member in `memberships.js` automatically strips them from `payment_focal_user_ids`).
  - `GET /api/business` returns `my_can_approve_payments` (`true` for `OWNER` or focal person).
- **Digital Wallet Order Verification Catch (`backend/src/modules/transactions/`)**:
  - Creating an order with `payment_method` in `MOBILE_WALLET`, `BANK_TRANSFER`, or `CARD` requires an active `payment_account_id` + tenant-owned `payment_proof_s3_key` screenshot, and forces `transaction_status = 'PENDING'`, `payment_status = 'UNPAID'`, `payment_approval_status = 'PENDING_APPROVAL'` (client passing `COMPLETED`/`PAID` rejected with `400`).
  - `/complete` and `/payment` return `409` on digital orders awaiting/failing approval so cashiers cannot bypass verification.
  - `POST /api/orders/:id/approve-payment` (`OWNER` or designated focal person): marks `COMPLETED`, `PAID`, `APPROVED` with `audit_logs`.
  - `POST /api/orders/:id/reject-payment` (`OWNER` or focal person, requires `reason`): marks `REJECTED` while keeping `PENDING`/`UNPAID`.
  - `POST /api/orders/:id/resubmit-payment`: allows attaching a new wallet account / screenshot and returns status to `PENDING_APPROVAL`.
- **Wallet Analytics (`backend/src/modules/dashboards/`)**:
  - `GET /api/dashboards/wallets` (accessible to `OWNER`, `MANAGER`, or designated focal persons): returns verified vs cash receipts, `by_wallet` totals & exact `BigInt` % share (`share_pct`), `daily` series, and up to 25 `pending_approvals`.

## Frontend (`frontend/src/`)
- `api.js`: `uploadMedia` (presigned `PUT` with automatic fallback to `POST /api/files/upload`), `fetchPresignedView`, `fetchPresignedViews`.
- `Dashboard.jsx`: Product image upload & table thumbnails, **Wallets & accounts** workspace screen, and **Payment Focal Person** toggles in **Team & access**.
- `OrdersPage.jsx`, `TransactionDetailModal.jsx`, `ExpensesPage.jsx`: Receiving wallet selector + mandatory screenshot upload on digital orders with explicit PENDING catch banner, screenshot viewer, Approve/Reject/Resubmit modals, and optional S3 receipt upload on expenses.
- `DashboardCharts.jsx` & `DashboardsPage.jsx`: `WalletReceiptsBarChart`, `WalletDistributionChart` (% share doughnut), and inline Pending Payment Verification Queue.

## Environment Variables (`backend/.env.example`, `env-checkpoints/phase-06.env.example`)
- `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT`, `S3_FORCE_PATH_STYLE`, `S3_PRESIGN_PUT_TTL_SECONDS`, `S3_PRESIGN_GET_TTL_SECONDS`, `S3_MAX_UPLOAD_MB`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` (leave keys blank on EC2 when using an IAM instance profile).

## Exit criteria
- [x] Private S3 presigned upload/view + binary proxy fallback with magic-byte & tenant-key validation
- [x] Product images (`products.image_s3_key`) & thumbnails in UI
- [x] Store wallet/bank accounts & Owner focal-person delegation (`business_settings.preferences`)
- [x] Mandatory screenshot + `PENDING` / `UNPAID` hold on digital wallet orders + Owner/Focal Person `/approve-payment`, `/reject-payment`, `/resubmit-payment`
- [x] Wallet Receipts Bar Chart, Wallet Distribution Graph, and verification queue (`GET /api/dashboards/wallets`)
- [x] Unit & mocked-API validation tests (`npm test -w backend`) and Vite production build (`npm run build -w frontend`) passing
- [ ] Apply `Database/010_phase6_s3_and_wallet_payments.sql`, run `RUN_DB_TESTS=1` DB tests, and verify S3 bucket CORS in deployed AWS/MinIO environment
