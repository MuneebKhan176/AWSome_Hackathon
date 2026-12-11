-- Phase 04 · Simple stock (Reduced MVP Roadmap).
-- Adds only `products.current_stock` as an additive column on the existing products table.
-- No separate inventory_movements or inventory_balances tables are created (14 tables total).

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS current_stock numeric(18,3) NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS products_low_stock_idx
  ON products (business_id, is_active, track_inventory)
  WHERE is_active = true AND track_inventory = true;
