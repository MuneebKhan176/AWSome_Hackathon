const router = require('express').Router();
const { resourceRouter } = require('../../platform/http/resource');
const { withTenant } = require('../../platform/database');
const { writeAudit } = require('../../platform/audit');
const { t, parseBody, parseQuery, requireUuidParam } = require('../../platform/http/validate');
const { badRequest, conflict, notFound, registerConflictMessages } = require('../../platform/http/errors');
const { requireRole, ROLES } = require('../../platform/tenancy');
const { assertTenantKey } = require('../../platform/storage/s3');
const {
  QTY_SCALE,
  addQty,
  subQty,
  compareFixed,
  formatFixed,
  parseFixed,
  significantDecimalPlaces,
} = require('../../platform/math/decimal');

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
  image_s3_key: t.string(512, { nullable: true }),
  current_stock: t.decimal(15, 3, { createOnly: true }),
  low_stock_threshold: t.decimal(15, 3),
  reorder_quantity: t.decimal(15, 3),
  is_active: t.bool(),
};

async function resolveActiveUnitAndCheckCategory(c, businessId, { unit_id, category_id }) {
  let unit = null;
  if (unit_id !== undefined) {
    unit = (await c.query(
      'SELECT id, code, decimal_places, is_active FROM units_of_measure WHERE business_id = $1 AND id = $2',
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
  return unit;
}

function assertUnitPrecision(unit, values, keys) {
  if (!unit) return;
  for (const key of keys) {
    if (values[key] === undefined) continue;
    if (significantDecimalPlaces(values[key]) > unit.decimal_places) {
      throw badRequest(`${key} for unit ${unit.code} allows at most ${unit.decimal_places} decimal place(s)`);
    }
  }
}

const adjustStockFields = {
  adjustment_type: t.enumOf(['ADD', 'SUBTRACT', 'SET'], { required: true }),
  quantity: t.decimal(15, 3, { required: true }),
  reason: t.string(240, { required: true, min: 2 }),
};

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
    track_inventory: { column: 'track_inventory', spec: { kind: 'boolString' } },
    low_stock: {
      spec: { kind: 'boolString' },
      sql: (val) => (val ? 'track_inventory = true AND current_stock <= low_stock_threshold' : null),
    },
  },
  createRoles: ['OWNER', 'MANAGER'],
  hooks: {
    beforeCreate: async (c, ctx, v) => {
      const unit = await resolveActiveUnitAndCheckCategory(c, ctx.businessId, v);
      if (v.image_s3_key) assertTenantKey(ctx.businessId, v.image_s3_key, ['products']);
      if (v.low_stock_threshold === undefined) {
        const s = (await c.query('SELECT default_low_stock_threshold FROM business_settings WHERE business_id = $1', [ctx.businessId])).rows[0];
        if (s) v.low_stock_threshold = s.default_low_stock_threshold;
      }
      assertUnitPrecision(unit, v, ['current_stock', 'low_stock_threshold', 'reorder_quantity']);
    },
    beforeUpdate: async (c, ctx, v, before) => {
      if (v.image_s3_key) assertTenantKey(ctx.businessId, v.image_s3_key, ['products']);
      const unit = await resolveActiveUnitAndCheckCategory(c, ctx.businessId, {
        unit_id: v.unit_id ?? before.unit_id,
        category_id: v.category_id,
      });
      assertUnitPrecision(unit, v, ['low_stock_threshold', 'reorder_quantity']);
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

router.post('/:id/adjust-stock', requireRole('OWNER', 'MANAGER'), async (req, res) => {
  const id = requireUuidParam(req.params.id);
  const { values } = parseBody(adjustStockFields, req.body);

  if (values.adjustment_type !== 'SET' && compareFixed(values.quantity, '0', QTY_SCALE) <= 0) {
    throw badRequest('quantity must be greater than zero for ADD or SUBTRACT');
  }

  const updated = await withTenant(req.ctx, async (c) => {
    const before = (await c.query(
      `SELECT p.*, u.code AS unit_code, u.decimal_places
         FROM products p
         JOIN units_of_measure u ON u.business_id = p.business_id AND u.id = p.unit_id
        WHERE p.business_id = $1 AND p.id = $2
        FOR UPDATE OF p`,
      [req.ctx.businessId, id]
    )).rows[0];
    if (!before) throw notFound();
    if (!before.track_inventory) {
      throw badRequest('Cannot adjust stock for a product that does not track inventory');
    }
    if (significantDecimalPlaces(values.quantity) > before.decimal_places) {
      throw badRequest(
        `Quantity for ${before.name} (${before.unit_code}) allows at most ${before.decimal_places} decimal place(s)`
      );
    }

    const qtyFormatted = formatFixed(parseFixed(values.quantity, QTY_SCALE), QTY_SCALE);
    let nextStock;
    if (values.adjustment_type === 'ADD') {
      nextStock = addQty(before.current_stock, qtyFormatted);
    } else if (values.adjustment_type === 'SUBTRACT') {
      nextStock = subQty(before.current_stock, qtyFormatted);
    } else {
      nextStock = qtyFormatted;
    }

    const settings = (await c.query(
      'SELECT allow_negative_stock FROM business_settings WHERE business_id = $1',
      [req.ctx.businessId]
    )).rows[0];
    const allowNegative = Boolean(settings?.allow_negative_stock);

    if (!allowNegative && compareFixed(nextStock, '0', QTY_SCALE) < 0) {
      throw conflict(`Insufficient stock for ${before.name} (${before.sku}): available ${before.current_stock}, requested deduction ${qtyFormatted}`);
    }

    const after = (await c.query(
      `UPDATE products SET current_stock = $3
        WHERE business_id = $1 AND id = $2
        RETURNING *`,
      [req.ctx.businessId, id, nextStock]
    )).rows[0];

    await writeAudit(c, req.ctx, {
      action: 'product.stock_adjusted',
      entityType: 'product',
      entityId: id,
      before,
      after,
      reason: `${values.adjustment_type} ${qtyFormatted}: ${values.reason}`,
    });
    return after;
  });

  res.json({ data: updated });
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
