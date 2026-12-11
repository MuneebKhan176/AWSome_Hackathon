const { resourceRouter } = require('../../platform/http/resource');
const { t } = require('../../platform/http/validate');
const { badRequest, registerConflictMessages } = require('../../platform/http/errors');

registerConflictMessages({
  product_categories_name_unique: 'A category with this name already exists',
  product_categories_code_unique: 'A category with this code already exists',
  product_categories_parent_fk: 'Parent category does not exist in this business',
  product_categories_not_self_parent: 'A category cannot be its own parent',
});

async function assertActiveParent(c, businessId, parentId) {
  if (!parentId) return;
  const parent = (await c.query(
    'SELECT is_active FROM product_categories WHERE business_id = $1 AND id = $2',
    [businessId, parentId]
  )).rows[0];
  if (!parent) throw badRequest('Parent category does not exist in this business');
  if (!parent.is_active) throw badRequest('Parent category is inactive');
}

module.exports = resourceRouter({
  table: 'product_categories',
  entityType: 'product_category',
  fields: {
    name: t.string(100, { required: true }),
    code: t.string(40, { nullable: true, transform: 'upper' }),
    parent_id: t.uuid({ nullable: true }),
    is_active: t.bool(),
  },
  searchColumns: ['name', 'code'],
  orderBy: 'name',
  active: { column: 'is_active', value: true },
  createRoles: ['OWNER', 'MANAGER'],
  hooks: {
    beforeCreate: async (c, ctx, v) => {
      await assertActiveParent(c, ctx.businessId, v.parent_id);
    },
    // Reject cycles: the new parent must not be this category or one of its descendants.
    beforeUpdate: async (c, ctx, v, before) => {
      if (!v.parent_id) return;
      if (v.parent_id === before.id) throw badRequest('A category cannot be its own parent');
      await assertActiveParent(c, ctx.businessId, v.parent_id);
      const { rows } = await c.query(
        `WITH RECURSIVE up AS (
           SELECT id, parent_id, 1 AS depth FROM product_categories WHERE business_id = $1 AND id = $2
           UNION ALL
           SELECT p.id, p.parent_id, up.depth + 1 FROM product_categories p
             JOIN up ON p.id = up.parent_id AND p.business_id = $1 WHERE up.depth < 50
         ) SELECT 1 FROM up WHERE id = $3 LIMIT 1`,
        [ctx.businessId, v.parent_id, before.id]
      );
      if (rows.length) throw badRequest('That parent would create a category loop');
    },
  },
});
