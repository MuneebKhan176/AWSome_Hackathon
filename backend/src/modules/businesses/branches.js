const { resourceRouter } = require('../../platform/http/resource');
const { t } = require('../../platform/http/validate');
const { badRequest, registerConflictMessages } = require('../../platform/http/errors');

registerConflictMessages({
  business_branches_code_unique: 'A branch with this code already exists',
  business_branches_one_primary: 'Another branch is already primary',
});

const fields = {
  branch_code: t.string(32, { required: true, transform: 'upper', pattern: /^[A-Z0-9_-]+$/, patternMessage: 'branch_code may use letters, digits, - and _' }),
  name: t.string(120, { required: true }),
  address_line_1: t.string(200, { nullable: true }),
  address_line_2: t.string(200, { nullable: true }),
  city: t.string(100, { nullable: true }),
  province: t.string(100, { nullable: true }),
  postal_code: t.string(20, { nullable: true }),
  phone: t.string(32, { nullable: true, pattern: /^(?=(?:.*\d){5,})[+0-9 ()-]{5,32}$/, patternMessage: 'phone has an invalid format' }),
  timezone: t.timezone(),
  is_primary: t.bool(),
  status: t.enumOf(['ACTIVE', 'INACTIVE']),
};

async function clearOtherPrimary(c, ctx, exceptId) {
  await c.query(
    'UPDATE business_branches SET is_primary = false WHERE business_id = $1 AND is_primary AND id IS DISTINCT FROM $2',
    [ctx.businessId, exceptId]
  );
}

module.exports = resourceRouter({
  table: 'business_branches',
  entityType: 'branch',
  fields,
  searchColumns: ['name', 'branch_code', 'city'],
  orderBy: 'is_primary DESC, name',
  active: { column: 'status', value: 'ACTIVE' },
  branchColumn: 'id', // branch-restricted members see/manage only their own branch
  createRoles: ['OWNER'],
  updateRoles: ['OWNER', 'MANAGER'],
  defaults: (ctx) => ({ timezone: ctx.timezone }),
  hooks: {
    beforeCreate: async (c, ctx, v) => {
      if (v.is_primary && v.status === 'INACTIVE') {
        throw badRequest('Primary branch must be active');
      }
      if (v.is_primary) await clearOtherPrimary(c, ctx, null);
    },
    beforeUpdate: async (c, ctx, v, before) => {
      const nextPrimary = v.is_primary ?? before.is_primary;
      const nextStatus = v.status ?? before.status;
      if (before.is_primary && (v.is_primary === false || v.status === 'INACTIVE')) {
        throw badRequest('Make another branch primary before changing or deactivating the primary branch');
      }
      if (nextPrimary && nextStatus === 'INACTIVE') {
        throw badRequest('An inactive branch cannot be made primary');
      }
      if (v.is_primary && !before.is_primary) {
        if (ctx.role !== 'OWNER') throw badRequest('Only an owner can change the primary branch');
        await clearOtherPrimary(c, ctx, before.id);
      }
    },
  },
});
