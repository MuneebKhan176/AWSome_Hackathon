const { resourceRouter } = require('../../platform/http/resource');
const { t } = require('../../platform/http/validate');
const { registerConflictMessages } = require('../../platform/http/errors');

registerConflictMessages({
  units_of_measure_code_unique: 'A unit with this code already exists',
  units_of_measure_decimal_places_check: 'decimal_places must be 0 to 3',
});

module.exports = resourceRouter({
  table: 'units_of_measure',
  entityType: 'unit_of_measure',
  fields: {
    // code and precision are fixed once created: stock quantities depend on them.
    code: t.string(20, { required: true, createOnly: true, transform: 'upper', pattern: /^[A-Z0-9_]+$/, patternMessage: 'code may use letters, digits and _' }),
    name: t.string(60, { required: true }),
    decimal_places: t.int(0, 3, { createOnly: true }),
    is_active: t.bool(),
  },
  searchColumns: ['code', 'name'],
  orderBy: 'code',
  active: { column: 'is_active', value: true },
  createRoles: ['OWNER', 'MANAGER'],
});
