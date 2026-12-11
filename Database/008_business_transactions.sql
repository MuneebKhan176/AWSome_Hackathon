-- Phase 03 · Reduced MVP combined transactions table (14th and final SQL table).
-- Stores both SALE (orders) and EXPENSE rows; line items and email delivery flags
-- are stored in JSONB columns. No separate order_items, expenses, payments,
-- inventory_movements, outbox_events, notifications, file_assets, or idempotency tables.

CREATE TABLE business_transactions (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id           uuid NOT NULL REFERENCES businesses (id),
  branch_id             uuid NOT NULL,
  type                  varchar(16)   NOT NULL,
  reference_no          varchar(40)   NOT NULL,
  customer_id           uuid,
  customer_name         varchar(160),
  customer_email        varchar(254),
  customer_phone        varchar(32),
  items                 jsonb         NOT NULL DEFAULT '[]'::jsonb,
  category              varchar(60),
  description           text,
  subtotal              numeric(19,4) NOT NULL DEFAULT 0,
  discount              numeric(19,4) NOT NULL DEFAULT 0,
  amount                numeric(19,4) NOT NULL,
  cost_total            numeric(19,4) NOT NULL DEFAULT 0,
  has_incomplete_cost   boolean       NOT NULL DEFAULT false,
  payment_method        varchar(24),
  payment_status        varchar(20)   NOT NULL,
  transaction_status    varchar(20)   NOT NULL,
  email_status          jsonb,
  idempotency_key       varchar(128),
  request_hash          char(64),
  public_tracking_token varchar(64),
  receipt_s3_key        varchar(512),
  qr_s3_key             varchar(512),
  stock_restored        boolean       NOT NULL DEFAULT false,
  cancelled_at          timestamptz,
  cancelled_by          uuid REFERENCES app_users (id),
  cancellation_reason   varchar(240),
  occurred_at           timestamptz   NOT NULL DEFAULT now(),
  created_by            uuid NOT NULL REFERENCES app_users (id),
  created_at            timestamptz   NOT NULL DEFAULT now(),
  updated_at            timestamptz   NOT NULL DEFAULT now(),

  CONSTRAINT business_transactions_tenant_id_unique UNIQUE (business_id, id),
  CONSTRAINT business_transactions_reference_unique UNIQUE (business_id, reference_no),
  CONSTRAINT business_transactions_branch_fk FOREIGN KEY (business_id, branch_id)
    REFERENCES business_branches (business_id, id),
  CONSTRAINT business_transactions_customer_fk FOREIGN KEY (business_id, customer_id)
    REFERENCES customers (business_id, id),
  CONSTRAINT business_transactions_type_check CHECK (type IN ('SALE', 'EXPENSE')),
  CONSTRAINT business_transactions_items_array_check CHECK (jsonb_typeof(items) = 'array'),
  CONSTRAINT business_transactions_email_status_check CHECK (email_status IS NULL OR jsonb_typeof(email_status) = 'object'),
  CONSTRAINT business_transactions_amounts_check CHECK (subtotal >= 0 AND discount >= 0 AND amount >= 0 AND cost_total >= 0),
  CONSTRAINT business_transactions_payment_method_check CHECK (
    payment_method IS NULL OR payment_method IN ('CASH', 'CARD', 'BANK_TRANSFER', 'MOBILE_WALLET', 'CREDIT', 'OTHER')
  ),
  CONSTRAINT business_transactions_category_check CHECK (
    category IS NULL OR category IN (
      'RENT', 'UTILITIES', 'SALARIES', 'SUPPLIES', 'TRANSPORT',
      'MARKETING', 'MAINTENANCE', 'TAXES_FEES', 'OTHER'
    )
  ),
  CONSTRAINT business_transactions_sale_rule CHECK (
    type <> 'SALE' OR (
      jsonb_array_length(items) >= 1
      AND category IS NULL
      AND receipt_s3_key IS NULL
      AND discount <= subtotal
      AND amount = subtotal - discount
      AND payment_method IS NOT NULL
      AND transaction_status IN ('PENDING', 'COMPLETED', 'CANCELLED')
      AND payment_status IN ('UNPAID', 'PARTIAL', 'PAID', 'REFUNDED')
    )
  ),
  CONSTRAINT business_transactions_expense_rule CHECK (
    type <> 'EXPENSE' OR (
      jsonb_array_length(items) = 0
      AND customer_id IS NULL
      AND customer_name IS NULL
      AND customer_email IS NULL
      AND customer_phone IS NULL
      AND subtotal = 0
      AND discount = 0
      AND cost_total = 0
      AND has_incomplete_cost = false
      AND amount > 0
      AND category IS NOT NULL
      AND description IS NOT NULL
      AND length(trim(description)) >= 2
      AND public_tracking_token IS NULL
      AND qr_s3_key IS NULL
      AND email_status IS NULL
      AND stock_restored = false
      AND transaction_status IN ('RECORDED', 'CANCELLED')
      AND payment_status IN ('UNPAID', 'PAID')
    )
  ),
  CONSTRAINT business_transactions_cancellation_rule CHECK (
    (transaction_status <> 'CANCELLED' AND cancelled_at IS NULL AND cancelled_by IS NULL AND cancellation_reason IS NULL)
    OR (transaction_status = 'CANCELLED' AND cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL AND cancellation_reason IS NOT NULL AND length(trim(cancellation_reason)) >= 2)
  )
);

CREATE UNIQUE INDEX business_transactions_idempotency_unique
  ON business_transactions (business_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE UNIQUE INDEX business_transactions_tracking_token_unique
  ON business_transactions (public_tracking_token)
  WHERE public_tracking_token IS NOT NULL;

CREATE INDEX business_transactions_biz_type_occurred_idx
  ON business_transactions (business_id, type, occurred_at DESC, id);

CREATE INDEX business_transactions_biz_branch_type_idx
  ON business_transactions (business_id, branch_id, type, occurred_at DESC);

CREATE INDEX business_transactions_biz_status_idx
  ON business_transactions (business_id, type, transaction_status, occurred_at DESC);

CREATE TRIGGER business_transactions_updated_at
  BEFORE UPDATE ON business_transactions
  FOR EACH ROW EXECUTE FUNCTION app_set_updated_at();

ALTER TABLE business_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation ON business_transactions;
CREATE POLICY tenant_isolation ON business_transactions
  USING (business_id = app_current_business_id())
  WITH CHECK (business_id = app_current_business_id());
