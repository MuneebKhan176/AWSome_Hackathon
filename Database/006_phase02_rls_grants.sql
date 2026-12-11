-- Phase 02 · Row-level security (defence in depth) + least-privilege runtime grants.
-- The runtime role karobar_app does not own these tables, so RLS applies to it.
-- The migrator/owner role bypasses RLS (needed for migrations and maintenance).

ALTER TABLE businesses            ENABLE ROW LEVEL SECURITY;
ALTER TABLE business_branches     ENABLE ROW LEVEL SECURITY;
ALTER TABLE business_memberships  ENABLE ROW LEVEL SECURITY;
ALTER TABLE business_settings     ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs            ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_categories    ENABLE ROW LEVEL SECURITY;
ALTER TABLE units_of_measure      ENABLE ROW LEVEL SECURITY;
ALTER TABLE products              ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_price_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_locations       ENABLE ROW LEVEL SECURITY;
ALTER TABLE suppliers             ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers             ENABLE ROW LEVEL SECURITY;

-- A user may see their own memberships across businesses (to pick a business),
-- but may only write memberships inside the selected business.
CREATE POLICY tenant_isolation ON business_memberships
  USING (business_id = app_current_business_id() OR user_id = app_current_user_id())
  WITH CHECK (business_id = app_current_business_id());

-- A user may see businesses they actively belong to; writes only to the selected business.
CREATE POLICY tenant_isolation ON businesses
  USING (
    id = app_current_business_id()
    OR EXISTS (SELECT 1 FROM business_memberships m
               WHERE m.business_id = businesses.id
                 AND m.user_id = app_current_user_id()
                 AND m.status = 'ACTIVE')
  )
  WITH CHECK (id = app_current_business_id());

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['business_branches', 'business_settings', 'audit_logs', 'product_categories',
                           'units_of_measure', 'products', 'product_price_history', 'stock_locations',
                           'suppliers', 'customers']
  LOOP
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (business_id = app_current_business_id()) WITH CHECK (business_id = app_current_business_id())',
      t);
  END LOOP;
END $$;

-- Runtime grants: no DELETE anywhere (records are archived/deactivated, not removed).
GRANT SELECT, INSERT, UPDATE ON app_users TO karobar_app;
GRANT SELECT, INSERT, UPDATE ON
  businesses, business_branches, business_memberships, business_settings,
  product_categories, units_of_measure, products, stock_locations, suppliers, customers
  TO karobar_app;
-- Append-only tables.
GRANT SELECT, INSERT ON audit_logs, product_price_history TO karobar_app;
