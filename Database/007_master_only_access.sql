-- Phase 02 · Tenant RLS policies for the master-account deployment.
-- The RDS master account may bypass RLS. Policies remain useful for any future
-- non-owner connection, but API authorization and explicit tenant filters are mandatory.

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

DROP POLICY IF EXISTS tenant_isolation ON business_memberships;
CREATE POLICY tenant_isolation ON business_memberships
  USING (business_id = app_current_business_id() OR user_id = app_current_user_id())
  WITH CHECK (business_id = app_current_business_id());

DROP POLICY IF EXISTS tenant_isolation ON businesses;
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
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (business_id = app_current_business_id()) WITH CHECK (business_id = app_current_business_id())',
      t);
  END LOOP;
END $$;

-- Remove the obsolete application login and every grant it held. This is safe
-- when the role is absent (fresh databases) and when it was created by migration 003.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'karobar_app') THEN
    EXECUTE 'REASSIGN OWNED BY karobar_app TO CURRENT_USER';
    EXECUTE 'DROP OWNED BY karobar_app';
    EXECUTE 'DROP ROLE karobar_app';
  END IF;
END $$;
