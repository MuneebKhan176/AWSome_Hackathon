-- Buyer marketplace: authenticated customer accounts, public store discovery,
-- customer-owned orders, verified payment proof, product reviews and fulfillment tracking.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS account_role varchar(20) NOT NULL DEFAULT 'BUSINESS';

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_account_role_check') THEN
    ALTER TABLE users ADD CONSTRAINT users_account_role_check
      CHECK (account_role IN ('BUSINESS', 'CUSTOMER'));
  END IF;
END $$;

ALTER TABLE business_transactions
  ADD COLUMN IF NOT EXISTS customer_user_id uuid REFERENCES app_users (id),
  ADD COLUMN IF NOT EXISTS fulfillment_status varchar(20) NOT NULL DEFAULT 'NOT_STARTED',
  ADD COLUMN IF NOT EXISTS fulfillment_tracking_no varchar(100),
  ADD COLUMN IF NOT EXISTS fulfillment_note varchar(240),
  ADD COLUMN IF NOT EXISTS fulfillment_updated_at timestamptz;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'business_transactions_fulfillment_status_check') THEN
    ALTER TABLE business_transactions ADD CONSTRAINT business_transactions_fulfillment_status_check
      CHECK (fulfillment_status IN ('NOT_STARTED', 'PROCESSING', 'SHIPPED', 'DELIVERED'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS business_transactions_customer_orders_idx
  ON business_transactions (customer_user_id, created_at DESC)
  WHERE customer_user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS product_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses (id),
  product_id uuid NOT NULL,
  transaction_id uuid NOT NULL,
  customer_user_id uuid NOT NULL REFERENCES app_users (id),
  rating smallint NOT NULL,
  review_text varchar(2000) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT product_reviews_tenant_id_unique UNIQUE (business_id, id),
  CONSTRAINT product_reviews_product_fk
    FOREIGN KEY (business_id, product_id) REFERENCES products (business_id, id),
  CONSTRAINT product_reviews_transaction_fk
    FOREIGN KEY (business_id, transaction_id) REFERENCES business_transactions (business_id, id),
  CONSTRAINT product_reviews_rating_check CHECK (rating BETWEEN 1 AND 5),
  CONSTRAINT product_reviews_text_check CHECK (length(trim(review_text)) BETWEEN 5 AND 2000),
  CONSTRAINT product_reviews_purchase_unique UNIQUE (business_id, product_id, transaction_id, customer_user_id)
);
CREATE INDEX IF NOT EXISTS product_reviews_product_created_idx
  ON product_reviews (business_id, product_id, created_at DESC);
CREATE TRIGGER product_reviews_updated_at
  BEFORE UPDATE ON product_reviews FOR EACH ROW EXECUTE FUNCTION app_set_updated_at();

-- A customer can read only their own purchase records without joining the store's
-- team. Existing business membership access continues to work unchanged.
DROP POLICY IF EXISTS tenant_isolation ON business_transactions;
CREATE POLICY tenant_isolation ON business_transactions
  USING (business_id = app_current_business_id())
  WITH CHECK (business_id = app_current_business_id());

-- Customer visibility is SELECT-only. A buyer cannot use RLS to insert or mutate
-- business transactions; checkout writes still require the store-scoped service.
DROP POLICY IF EXISTS marketplace_customer_orders_read ON business_transactions;
CREATE POLICY marketplace_customer_orders_read ON business_transactions
  FOR SELECT
  USING (type = 'SALE' AND customer_user_id = app_current_user_id());

-- Public directory data is visible only for stores that opted into discovery.
DROP POLICY IF EXISTS marketplace_public_settings ON business_settings;
CREATE POLICY marketplace_public_settings ON business_settings FOR SELECT
  USING (COALESCE(preferences->>'public_profile_enabled', 'false') = 'true');

DROP POLICY IF EXISTS marketplace_public_businesses ON businesses;
CREATE POLICY marketplace_public_businesses ON businesses FOR SELECT
  USING (
    status = 'ACTIVE'
    AND EXISTS (
      SELECT 1 FROM business_settings s
       WHERE s.business_id = businesses.id
         AND COALESCE(s.preferences->>'public_profile_enabled', 'false') = 'true'
    )
  );

DO $$ DECLARE tbl text; BEGIN
  FOREACH tbl IN ARRAY ARRAY['products', 'product_categories', 'units_of_measure'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS marketplace_public_catalogue ON %I', tbl);
    EXECUTE format(
      'CREATE POLICY marketplace_public_catalogue ON %I FOR SELECT USING (is_active = true AND EXISTS (SELECT 1 FROM business_settings s WHERE s.business_id = %I.business_id AND COALESCE(s.preferences->>''public_profile_enabled'', ''false'') = ''true''))',
      tbl, tbl
    );
  END LOOP;
END $$;

ALTER TABLE product_reviews ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS marketplace_product_reviews_read ON product_reviews;
CREATE POLICY marketplace_product_reviews_read ON product_reviews FOR SELECT
  USING (
    customer_user_id = app_current_user_id()
    OR EXISTS (
      SELECT 1 FROM business_settings s
       WHERE s.business_id = product_reviews.business_id
         AND COALESCE(s.preferences->>'public_profile_enabled', 'false') = 'true'
    )
  );
DROP POLICY IF EXISTS marketplace_product_reviews_insert ON product_reviews;
CREATE POLICY marketplace_product_reviews_insert ON product_reviews FOR INSERT
  WITH CHECK (
    customer_user_id = app_current_user_id()
    AND EXISTS (
      SELECT 1 FROM business_transactions tx
       WHERE tx.business_id = product_reviews.business_id
         AND tx.id = product_reviews.transaction_id
         AND tx.customer_user_id = app_current_user_id()
         AND tx.type = 'SALE'
         AND tx.transaction_status = 'COMPLETED'
         AND tx.payment_status = 'PAID'
         AND EXISTS (
           SELECT 1 FROM jsonb_array_elements(tx.items) item
            WHERE item->>'product_id' = product_reviews.product_id::text
         )
    )
  );
