const { resourceRouter } = require('../../platform/http/resource');
const { t } = require('../../platform/http/validate');
const { registerConflictMessages } = require('../../platform/http/errors');

registerConflictMessages({
  suppliers_code_unique: 'A supplier with this code already exists',
  suppliers_terms_check: 'payment_terms_days must be 0 to 365',
});

module.exports = resourceRouter({
  table: 'suppliers',
  entityType: 'supplier',
  fields: {
    supplier_code: t.string(40, { nullable: true, transform: 'upper' }),
    name: t.string(160, { required: true }),
    contact_name: t.string(120, { nullable: true }),
    phone: t.string(32, { nullable: true, pattern: /^(?=(?:.*\d){5,})[+0-9 ()-]{5,32}$/, patternMessage: 'phone has an invalid format' }),
    email: t.email({ nullable: true }),
    address: t.string(1000, { nullable: true }),
    payment_terms_days: t.int(0, 365),
    notes: t.string(2000, { nullable: true }),
    status: t.enumOf(['ACTIVE', 'INACTIVE']),
  },
  searchColumns: ['name', 'supplier_code', 'phone', 'contact_name'],
  orderBy: 'name',
  active: { column: 'status', value: 'ACTIVE' },
  createRoles: ['OWNER', 'MANAGER'],
});
