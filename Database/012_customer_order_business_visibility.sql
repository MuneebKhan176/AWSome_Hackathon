-- Keep a customer's own order history accessible even when its store is no longer public.
DROP POLICY IF EXISTS marketplace_customer_order_businesses ON businesses;
CREATE POLICY marketplace_customer_order_businesses ON businesses FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM business_transactions tx
     WHERE tx.business_id = businesses.id
       AND tx.customer_user_id = app_current_user_id()
       AND tx.type = 'SALE'
  ));
