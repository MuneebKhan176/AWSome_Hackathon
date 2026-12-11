const router = require('express').Router();
const { resourceRouter } = require('../../platform/http/resource');
const { withTenant } = require('../../platform/database');
const { t, parseQuery, requireUuidParam } = require('../../platform/http/validate');
const { badRequest, notFound, registerConflictMessages } = require('../../platform/http/errors');
const { requireRole, ROLES } = require('../../platform/tenancy');

registerConflictMessages({
  products_sku_unique: 'A product with this SKU already exists',
  products_barcode_unique: 'A product with this barcode already exists',
  products_unit_fk: 'Unit does not exist in this business',
  products_category_fk: 'Category does not exist in this business',
  products_prices_check: 'Prices cannot be negative',
  products_quantities_check: 'Quantities cannot be negative',
});

const fields = {
  sku: t.string(64, { required: true, transform: 'upper' }),
  barcode: t.string(64, { nullable: true }),
  name: t.string(160, { required: true }),
  description: t.string(2000, { nullable: true }),
  category_id: t.uuid({ nullable: true }),
  unit_id: t.uuid({ required: true }),
  track_inventory: t.bool(),
  default_selling_price: t.decimal(15, 4, { required: true }),
  default_cost_price: t.decimal(15, 4, { nullable: true }),
  low_stock_threshold: t.decimal(15, 3),
  reorder_quantity: t.decimal(15, 3),
  is_active: t.bool(),
};

async function assertActiveRefs(c, businessId, { unit_id, category_id }) {
  if (unit_id !== undefined) {
    const unit = (await c.query(
      'SELECT is_active FROM units_of_measure WHERE business_id = $1 AND id = $2',
      [businessId, unit_id]
    )).rows[0];
    if (!unit) throw badRequest('Unit does not exist in this business');
    if (!unit.is_active) throw badRequest('Unit is inactive');
  }
  if (category_id !== undefined && category_id !== null) {
    const cat = (await c.query(
      'SELECT is_active FROM product_categories WHERE business_id = $1 AND id = $2',
      [businessId, category_id]
    )).rows[0];
    if (!cat) throw badRequest('Category does not exist in this business');
    if (!cat.is_active) throw badRequest('Category is inactive');
  }
}

const resource = resourceRouter({
  table: 'products',
  entityType: 'product',
  fields,
  extraFields: { price_change_reason: t.string(240, { nullable: true }) },
  searchColumns: ['name', 'sku', 'barcode'],
  orderBy: 'name',
  active: { column: 'is_active', value: true },
  filters: {
    category_id: { column: 'category_id', spec: t.uuid() },
  },
  createRoles: ['OWNER', 'MANAGER'],
  hooks: {
    beforeCreate: async (c, ctx, v) => {
      await assertActiveRefs(c, ctx.businessId, v);
      if (v.low_stock_threshold === undefined) {
        const s = (await c.query('SELECT default_low_stock_threshold FROM business_settings WHERE business_id = $1', [ctx.businessId])).rows[0];
        if (s) v.low_stock_threshold = s.default_low_stock_threshold;
      }
    },
    beforeUpdate: async (c, ctx, v, before) => {
      await assertActiveRefs(c, ctx.businessId, v);
      if (v.is_active === false && before.is_active) v.archived_at = new Date();
      if (v.is_active === true && !before.is_active) v.archived_at = null;
    },
    // Price changes are recorded append-only; future order lines keep their own price snapshot.
    afterUpdate: async (c, ctx, before, after, extras) => {
      if (before.default_selling_price === after.default_selling_price) return;
      await c.query(
        `INSERT INTO product_price_history (business_id, product_id, old_selling_price, new_selling_price, reason, changed_by)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [ctx.businessId, after.id, before.default_selling_price, after.default_selling_price, extras.price_change_reason ?? null, ctx.userId]
      );
    },
  },
});

router.get('/:id/price-history', requireRole(...ROLES), async (req, res) => {
  const id = requireUuidParam(req.params.id);
  const { limit, offset } = parseQuery({}, req.query);
  const rows = await withTenant(req.ctx, async (c) => {
    const exists = (await c.query('SELECT 1 FROM products WHERE business_id = $1 AND id = $2', [req.ctx.businessId, id])).rows[0];
    if (!exists) throw notFound();
    return (await c.query(
      `SELECT h.*, u.full_name AS changed_by_name FROM product_price_history h
         JOIN app_users u ON u.id = h.changed_by
        WHERE h.business_id = $1 AND h.product_id = $2
        ORDER BY h.effective_at DESC, h.id LIMIT $3 OFFSET $4`,
      [req.ctx.businessId, id, limit + 1, offset]
    )).rows;
  });
  res.json({ data: rows.slice(0, limit), page: { limit, offset, hasMore: rows.length > limit } });
});
router.use('/', resource);

module.exports = router;
