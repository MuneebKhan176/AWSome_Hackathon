// Creates a clearly-labelled SAMPLE business for an existing signed-up user.
// Runs as the runtime role through the same tenant context and RLS as the API.
//   SEED_OWNER_EMAIL=you@example.com npm run seed:demo -w backend
const { randomUUID } = require('crypto');
const { pool, withTenant } = require('../platform/database');
const { resolveAppUser } = require('../platform/tenancy');
const { bootstrapBusiness } = require('../modules/businesses/bootstrap');

const CATEGORIES = ['Grocery', 'Beverages', 'Household', 'Personal Care'];
// [sku, name, category, unit, selling price, cost price]
const PRODUCTS = [
  ['RICE-BAS-5KG', 'Basmati Rice 5 kg (sample)', 'Grocery', 'PACK', '2450.0000', '2180.0000'],
  ['SUGAR-1KG', 'Sugar 1 kg (sample)', 'Grocery', 'PACK', '165.0000', '150.0000'],
  ['ATTA-10KG', 'Wheat Flour 10 kg (sample)', 'Grocery', 'PACK', '1350.0000', '1240.0000'],
  ['OIL-COOK-1L', 'Cooking Oil 1 L (sample)', 'Grocery', 'PCS', '560.0000', '515.0000'],
  ['DAAL-CHANA', 'Chana Daal loose (sample)', 'Grocery', 'KG', '320.0000', '285.0000'],
  ['TEA-250G', 'Black Tea 250 g (sample)', 'Beverages', 'PACK', '480.0000', '430.0000'],
  ['WATER-1.5L', 'Mineral Water 1.5 L (sample)', 'Beverages', 'PCS', '90.0000', '72.0000'],
  ['SOAP-BATH', 'Bath Soap (sample)', 'Personal Care', 'PCS', '120.0000', '98.0000'],
  ['DETERGENT-1KG', 'Washing Powder 1 kg (sample)', 'Household', 'PACK', '390.0000', '350.0000'],
];
const SUPPLIERS = [['SUP-001', 'Sample Wholesale Traders', 15], ['SUP-002', 'Sample Beverage Distributors', 7]];
const CUSTOMERS = [['CUST-001', 'Sample Walk-in Regular'], ['CUST-002', 'Sample Hotel Account'], ['CUST-003', 'Sample Neighbourhood Family']];

(async () => {
  const email = (process.env.SEED_OWNER_EMAIL || '').trim().toLowerCase();
  if (!email) throw new Error('Set SEED_OWNER_EMAIL to the email of an account that has already signed up');
  const account = (await pool.query('SELECT id::text AS sub FROM users WHERE lower(email) = $1', [email])).rows[0];
  if (!account) throw new Error(`No signed-up account for ${email}`);
  const user = await resolveAppUser(account.sub);

  const businessId = randomUUID();
  const ctx = { businessId, userId: user.id, requestId: 'seed-demo-business' };
  await withTenant(ctx, async (c) => {
    const existing = (await c.query(
      `SELECT b.id FROM businesses b JOIN business_memberships m ON m.business_id = b.id
        WHERE m.user_id = $1 AND b.display_name = 'Sample Kiryana Store'`, [user.id]
    )).rows[0];
    if (existing) { console.log('Sample business already exists:', existing.id); return; }

    await bootstrapBusiness(c, ctx, { businessId, displayName: 'Sample Kiryana Store', businessType: 'RETAIL_WHOLESALE' });
    await c.query(
      `INSERT INTO stock_locations (business_id, branch_id, code, name, location_type)
       SELECT $1, id, 'MAIN-STORE', 'Back storeroom', 'STORAGE' FROM business_branches WHERE business_id = $1 AND is_primary`,
      [businessId]
    );
    const units = Object.fromEntries((await c.query('SELECT code, id FROM units_of_measure WHERE business_id = $1', [businessId])).rows.map((r) => [r.code, r.id]));
    const cats = {};
    for (const name of CATEGORIES) {
      cats[name] = (await c.query('INSERT INTO product_categories (business_id, name) VALUES ($1, $2) RETURNING id', [businessId, name])).rows[0].id;
    }
    for (const [sku, name, cat, unit, sell, cost] of PRODUCTS) {
      await c.query(
        `INSERT INTO products (business_id, category_id, unit_id, sku, name, default_selling_price, default_cost_price, current_stock, low_stock_threshold, reorder_quantity)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 50, 10, 25)`,
        [businessId, cats[cat], units[unit], sku, name, sell, cost]
      );
    }
    for (const [code, name, terms] of SUPPLIERS) {
      await c.query('INSERT INTO suppliers (business_id, supplier_code, name, payment_terms_days, notes) VALUES ($1, $2, $3, $4, $5)',
        [businessId, code, name, terms, 'Sample data for demo']);
    }
    for (const [code, name] of CUSTOMERS) {
      await c.query('INSERT INTO customers (business_id, customer_code, display_name, notes) VALUES ($1, $2, $3, $4)',
        [businessId, code, name, 'Sample data for demo; no marketing consent']);
    }
    console.log('Created sample business', businessId, 'owned by', email);
  });
})()
  .catch((err) => { console.error('Seed failed:', err.message); process.exitCode = 1; })
  .finally(() => pool.end());
