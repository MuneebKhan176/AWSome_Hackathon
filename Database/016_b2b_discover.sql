-- Phase 08 · Owner-to-owner business discovery and B2B stock procurement.
-- A buyer expense and seller sale are linked; both inventory changes commit atomically.
ALTER TABLE business_transactions
  ADD COLUMN IF NOT EXISTS source_channel varchar(24) NOT NULL DEFAULT 'INTERNAL',
  ADD COLUMN IF NOT EXISTS counterparty_business_id uuid,
  ADD COLUMN IF NOT EXISTS counterparty_transaction_id uuid,
  ADD COLUMN IF NOT EXISTS inventory_receipt jsonb;

ALTER TABLE business_transactions
  ADD CONSTRAINT business_transactions_source_channel_check
    CHECK (source_channel IN ('INTERNAL', 'CUSTOMER_MARKETPLACE', 'B2B_PURCHASE', 'B2B_SALE')),
  ADD CONSTRAINT business_transactions_counterparty_pair_check
    CHECK ((counterparty_business_id IS NULL) = (counterparty_transaction_id IS NULL)),
  ADD CONSTRAINT business_transactions_counterparty_fk
    FOREIGN KEY (counterparty_business_id, counterparty_transaction_id)
    REFERENCES business_transactions (business_id, id)
    DEFERRABLE INITIALLY DEFERRED,
  ADD CONSTRAINT business_transactions_b2b_type_check
    CHECK (
      (source_channel <> 'B2B_PURCHASE' OR type = 'EXPENSE')
      AND (source_channel <> 'B2B_SALE' OR type = 'SALE')
    ),
  ADD CONSTRAINT business_transactions_inventory_receipt_check
    CHECK (inventory_receipt IS NULL OR jsonb_typeof(inventory_receipt) = 'array');

CREATE INDEX IF NOT EXISTS business_transactions_b2b_counterparty_idx
  ON business_transactions (counterparty_business_id, counterparty_transaction_id)
  WHERE source_channel IN ('B2B_PURCHASE', 'B2B_SALE');

CREATE INDEX IF NOT EXISTS business_transactions_b2b_purchases_idx
  ON business_transactions (business_id, created_at DESC)
  WHERE type = 'EXPENSE' AND source_channel = 'B2B_PURCHASE';
