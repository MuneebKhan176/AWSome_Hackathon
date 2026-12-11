const { resourceRouter } = require('../../platform/http/resource');
const { t } = require('../../platform/http/validate');
const { badRequest, registerConflictMessages } = require('../../platform/http/errors');

registerConflictMessages({
  stock_locations_code_unique: 'A stock location with this code already exists',
  stock_locations_branch_fk: 'Branch does not exist in this business',
  stock_locations_one_default_per_branch: 'That branch already has a default stock location',
});

async function assertActiveBranch(c, businessId, branchId) {
  const branch = (await c.query(
    'SELECT status FROM business_branches WHERE business_id = $1 AND id = $2',
    [businessId, branchId]
  )).rows[0];
  if (!branch) throw badRequest('Branch does not exist in this business');
  if (branch.status !== 'ACTIVE') throw badRequest('Branch is inactive');
}

async function clearOtherDefault(c, ctx, branchId, exceptId) {
  await c.query(
    `UPDATE stock_locations SET is_default = false
      WHERE business_id = $1 AND branch_id = $2 AND is_default AND id IS DISTINCT FROM $3`,
    [ctx.businessId, branchId, exceptId]
  );
}

module.exports = resourceRouter({
  table: 'stock_locations',
  entityType: 'stock_location',
  fields: {
    branch_id: t.uuid({ required: true }),
    code: t.string(32, { required: true, transform: 'upper', pattern: /^[A-Z0-9_-]+$/, patternMessage: 'code may use letters, digits, - and _' }),
    name: t.string(100, { required: true }),
    location_type: t.enumOf(['SHOP_FLOOR', 'STORAGE', 'WAREHOUSE', 'OTHER']),
    is_default: t.bool(),
    is_active: t.bool(),
  },
  searchColumns: ['code', 'name'],
  orderBy: 'is_default DESC, name',
  active: { column: 'is_active', value: true },
  branchColumn: 'branch_id',
  createRoles: ['OWNER', 'MANAGER'],
  hooks: {
    beforeCreate: async (c, ctx, v) => {
      await assertActiveBranch(c, ctx.businessId, v.branch_id);
      if (v.is_default && v.is_active === false) {
        throw badRequest('Default stock location must be active');
      }
      if (v.is_default) await clearOtherDefault(c, ctx, v.branch_id, null);
    },
    beforeUpdate: async (c, ctx, v, before) => {
      if (v.branch_id !== undefined) {
        await assertActiveBranch(c, ctx.businessId, v.branch_id);
      }
      if (before.is_default && (v.is_default === false || v.is_active === false)) {
        throw badRequest('Make another stock location default before changing or deactivating the default location');
      }
      const nextDefault = v.is_default ?? before.is_default;
      const nextActive = v.is_active ?? before.is_active;
      if (nextDefault && !nextActive) {
        throw badRequest('An inactive stock location cannot be made default');
      }
      if (nextDefault && (v.is_default || (v.branch_id && v.branch_id !== before.branch_id))) {
        await clearOtherDefault(c, ctx, v.branch_id ?? before.branch_id, before.id);
      }
    },
  },
});
