-- Phase 06 · Private S3 media keys + wallet payment proof & focal/owner approval.
-- Preserves the 14 SQL tables total (ADR-003): additive columns only on `products` and `business_transactions`.

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS image_s3_key varchar(512);

ALTER TABLE business_transactions
  ADD COLUMN IF NOT EXISTS payment_account_id       varchar(64),
  ADD COLUMN IF NOT EXISTS payment_account_label    varchar(120),
  ADD COLUMN IF NOT EXISTS payment_account_provider varchar(32),
  ADD COLUMN IF NOT EXISTS payment_proof_s3_key     varchar(512),
  ADD COLUMN IF NOT EXISTS payment_approval_status  varchar(24) NOT NULL DEFAULT 'NOT_REQUIRED',
  ADD COLUMN IF NOT EXISTS payment_approved_by      uuid REFERENCES app_users (id),
  ADD COLUMN IF NOT EXISTS payment_approved_at      timestamptz,
  ADD COLUMN IF NOT EXISTS payment_approval_note    varchar(240);

ALTER TABLE business_transactions
  DROP CONSTRAINT IF EXISTS business_transactions_payment_approval_status_check,
  ADD CONSTRAINT business_transactions_payment_approval_status_check CHECK (
    payment_approval_status IN ('NOT_REQUIRED', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED')
  );

ALTER TABLE business_transactions
  DROP CONSTRAINT IF EXISTS business_transactions_payment_provider_check,
  ADD CONSTRAINT business_transactions_payment_provider_check CHECK (
    payment_account_provider IS NULL OR payment_account_provider IN (
      'JAZZCASH', 'EASYPAISA', 'NAYAPAY', 'SADAPAY', 'BANK_TRANSFER', 'RAAST', 'OTHER'
    )
  );

ALTER TABLE business_transactions
  DROP CONSTRAINT IF EXISTS business_transactions_expense_no_wallet_proof,
  ADD CONSTRAINT business_transactions_expense_no_wallet_proof CHECK (
    type <> 'EXPENSE' OR (
      payment_account_id IS NULL
      AND payment_account_label IS NULL
      AND payment_account_provider IS NULL
      AND payment_proof_s3_key IS NULL
      AND payment_approval_status = 'NOT_REQUIRED'
      AND payment_approved_by IS NULL
      AND payment_approved_at IS NULL
      AND payment_approval_note IS NULL
    )
  );

ALTER TABLE business_transactions
  DROP CONSTRAINT IF EXISTS business_transactions_wallet_approval_rule,
  ADD CONSTRAINT business_transactions_wallet_approval_rule CHECK (
    type <> 'SALE' OR (
      payment_approval_status = 'NOT_REQUIRED'
      OR (payment_approval_status IN ('PENDING_APPROVAL', 'APPROVED', 'REJECTED') AND payment_proof_s3_key IS NOT NULL AND payment_account_id IS NOT NULL)
    )
  );

ALTER TABLE business_transactions
  DROP CONSTRAINT IF EXISTS business_transactions_pending_approval_not_paid,
  ADD CONSTRAINT business_transactions_pending_approval_not_paid CHECK (
    NOT (payment_approval_status IN ('PENDING_APPROVAL', 'REJECTED') AND (transaction_status = 'COMPLETED' OR payment_status IN ('PAID', 'PARTIAL')))
  );

CREATE INDEX IF NOT EXISTS business_transactions_wallet_idx
  ON business_transactions (business_id, type, payment_approval_status, payment_account_id, occurred_at DESC);
