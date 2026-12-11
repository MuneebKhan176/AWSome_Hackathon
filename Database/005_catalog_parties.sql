-- Phase 02 · Product catalogue and parties (7 tables): product_categories, units_of_measure,
-- products, product_price_history, stock_locations, suppliers, customers.
-- Money NUMERIC(19,4), quantities NUMERIC(18,3). Parent references are tenant-aware composites.

CREATE TABLE product_categories (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses (id),
  parent_id   uuid,
  name        varchar(100) NOT NULL,
  code        varchar(40),
  is_active   boolean      NOT NULL DEFAULT true,
  created_at  timestamptz  NOT NULL DEFAULT now(),
  updated_at  timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT product_categories_tenant_id_unique UNIQUE (business_id, id),
  CONSTRAINT product_categories_parent_fk FOREIGN KEY (business_id, parent_id) REFERENCES product_categories (business_id, id),
  CONSTRAINT product_categories_not_self_parent CHECK (parent_id IS NULL OR parent_id <> id)
);
CREATE UNIQUE INDEX product_categories_name_unique ON product_categories (business_id, lower(name));
CREATE UNIQUE INDEX product_categories_code_unique ON product_categories (business_id, code) WHERE code IS NOT NULL;

CREATE TABLE units_of_measure (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id    uuid NOT NULL REFERENCES businesses (id),
  code           varchar(20) NOT NULL,
  name           varchar(60) NOT NULL,
  decimal_places smallint    NOT NULL DEFAULT 0,
  is_active      boolean     NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT units_of_measure_tenant_id_unique UNIQUE (business_id, id),
  CONSTRAINT units_of_measure_code_unique UNIQUE (business_id, code),
  CONSTRAINT units_of_measure_decimal_places_check CHECK (decimal_places BETWEEN 0 AND 3)
);

CREATE TABLE products (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id           uuid NOT NULL REFERENCES businesses (id),
  category_id           uuid,
  unit_id               uuid NOT NULL,
  sku                   varchar(64)   NOT NULL,
  barcode               varchar(64),
  name                  varchar(160)  NOT NULL,
  description           text,
  track_inventory       boolean       NOT NULL DEFAULT true,
  default_selling_price numeric(19,4) NOT NULL DEFAULT 0,
  default_cost_price    numeric(19,4),
  low_stock_threshold   numeric(18,3) NOT NULL DEFAULT 0,
  reorder_quantity      numeric(18,3) NOT NULL DEFAULT 0,
  is_active             boolean       NOT NULL DEFAULT true,
  archived_at           timestamptz,
  created_at            timestamptz   NOT NULL DEFAULT now(),
  updated_at            timestamptz   NOT NULL DEFAULT now(),
  CONSTRAINT products_tenant_id_unique UNIQUE (business_id, id),
  CONSTRAINT products_sku_unique UNIQUE (business_id, sku),
  CONSTRAINT products_category_fk FOREIGN KEY (business_id, category_id) REFERENCES product_categories (business_id, id),
  CONSTRAINT products_unit_fk FOREIGN KEY (business_id, unit_id) REFERENCES units_of_measure (business_id, id),
  CONSTRAINT products_prices_check CHECK (default_selling_price >= 0 AND (default_cost_price IS NULL OR default_cost_price >= 0)),
  CONSTRAINT products_quantities_check CHECK (low_stock_threshold >= 0 AND reorder_quantity >= 0)
);
CREATE UNIQUE INDEX products_barcode_unique ON products (business_id, barcode) WHERE barcode IS NOT NULL;
CREATE INDEX products_business_name_idx ON products (business_id, lower(name));
CREATE INDEX products_business_category_idx ON products (business_id, category_id);

-- Append-only price audit trail (INSERT/SELECT grants only).
CREATE TABLE product_price_history (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id       uuid NOT NULL REFERENCES businesses (id),
  product_id        uuid NOT NULL,
  old_selling_price numeric(19,4) NOT NULL,
  new_selling_price numeric(19,4) NOT NULL,
  effective_at      timestamptz   NOT NULL DEFAULT now(),
  reason            varchar(240),
  changed_by        uuid NOT NULL REFERENCES app_users (id),
  created_at        timestamptz   NOT NULL DEFAULT now(),
  CONSTRAINT product_price_history_product_fk FOREIGN KEY (business_id, product_id) REFERENCES products (business_id, id)
);
CREATE INDEX product_price_history_product_idx ON product_price_history (business_id, product_id, effective_at DESC);

CREATE TABLE stock_locations (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id   uuid NOT NULL REFERENCES businesses (id),
  branch_id     uuid NOT NULL,
  code          varchar(32)  NOT NULL,
  name          varchar(100) NOT NULL,
  location_type varchar(24)  NOT NULL DEFAULT 'SHOP_FLOOR',
  is_default    boolean      NOT NULL DEFAULT false,
  is_active     boolean      NOT NULL DEFAULT true,
  created_at    timestamptz  NOT NULL DEFAULT now(),
  updated_at    timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT stock_locations_tenant_id_unique UNIQUE (business_id, id),
  CONSTRAINT stock_locations_code_unique UNIQUE (business_id, code),
  CONSTRAINT stock_locations_branch_fk FOREIGN KEY (business_id, branch_id) REFERENCES business_branches (business_id, id),
  CONSTRAINT stock_locations_type_check CHECK (location_type IN ('SHOP_FLOOR', 'STORAGE', 'WAREHOUSE', 'OTHER'))
);
CREATE UNIQUE INDEX stock_locations_one_default_per_branch ON stock_locations (business_id, branch_id) WHERE is_default;

CREATE TABLE suppliers (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id        uuid NOT NULL REFERENCES businesses (id),
  supplier_code      varchar(40),
  name               varchar(160) NOT NULL,
  contact_name       varchar(120),
  phone              varchar(32),
  email              varchar(254),
  address            text,
  payment_terms_days integer      NOT NULL DEFAULT 0,
  notes              text,
  status             varchar(20)  NOT NULL DEFAULT 'ACTIVE',
  created_at         timestamptz  NOT NULL DEFAULT now(),
  updated_at         timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT suppliers_tenant_id_unique UNIQUE (business_id, id),
  CONSTRAINT suppliers_terms_check CHECK (payment_terms_days BETWEEN 0 AND 365),
  CONSTRAINT suppliers_status_check CHECK (status IN ('ACTIVE', 'INACTIVE'))
);
CREATE UNIQUE INDEX suppliers_code_unique ON suppliers (business_id, supplier_code) WHERE supplier_code IS NOT NULL;
CREATE INDEX suppliers_business_name_idx ON suppliers (business_id, lower(name));

-- marketing_consent is explicit and never inferred from having a phone number.
CREATE TABLE customers (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id        uuid NOT NULL REFERENCES businesses (id),
  customer_code      varchar(40),
  display_name       varchar(160) NOT NULL,
  phone              varchar(32),
  email              varchar(254),
  address            text,
  marketing_consent  boolean      NOT NULL DEFAULT false,
  preferred_language varchar(12),
  notes              text,
  status             varchar(20)  NOT NULL DEFAULT 'ACTIVE',
  created_at         timestamptz  NOT NULL DEFAULT now(),
  updated_at         timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT customers_tenant_id_unique UNIQUE (business_id, id),
  CONSTRAINT customers_status_check CHECK (status IN ('ACTIVE', 'INACTIVE'))
);
CREATE UNIQUE INDEX customers_code_unique ON customers (business_id, customer_code) WHERE customer_code IS NOT NULL;
CREATE INDEX customers_business_name_idx ON customers (business_id, lower(display_name));
CREATE INDEX customers_business_phone_idx ON customers (business_id, phone) WHERE phone IS NOT NULL;

CREATE TRIGGER product_categories_updated_at BEFORE UPDATE ON product_categories FOR EACH ROW EXECUTE FUNCTION app_set_updated_at();
CREATE TRIGGER products_updated_at BEFORE UPDATE ON products FOR EACH ROW EXECUTE FUNCTION app_set_updated_at();
CREATE TRIGGER stock_locations_updated_at BEFORE UPDATE ON stock_locations FOR EACH ROW EXECUTE FUNCTION app_set_updated_at();
CREATE TRIGGER suppliers_updated_at BEFORE UPDATE ON suppliers FOR EACH ROW EXECUTE FUNCTION app_set_updated_at();
CREATE TRIGGER customers_updated_at BEFORE UPDATE ON customers FOR EACH ROW EXECUTE FUNCTION app_set_updated_at();
