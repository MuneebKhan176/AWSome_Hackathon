// Creates a new tenant with its required master records in the caller's transaction.
// Caller must have set the tenant context to `businessId` (withTenant) or be the table owner.
const { writeAudit } = require('../../platform/audit');

const DEFAULT_UNITS = [
  ['PCS', 'Piece', 0], ['KG', 'Kilogram', 3], ['G', 'Gram', 0], ['LTR', 'Litre', 3],
  ['ML', 'Millilitre', 0], ['PACK', 'Pack', 0], ['DOZEN', 'Dozen', 0], ['BOX', 'Box', 0],
];

const slugify = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'business';

async function bootstrapBusiness(client, ctx, input) {
  const {
    businessId, displayName, legalName = null, businessType = 'RETAIL',
    currency = 'PKR', timezone = 'Asia/Karachi', branchName = 'Main Branch', city = null, province = null,
  } = input;

  const business = (await client.query(
    `INSERT INTO businesses (id, slug, display_name, legal_name, business_type, default_currency, timezone)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [businessId, `${slugify(displayName)}-${businessId.slice(0, 8)}`, displayName, legalName, businessType, currency, timezone]
  )).rows[0];

  await client.query(
    'INSERT INTO business_settings (business_id, currency, timezone) VALUES ($1, $2, $3)',
    [businessId, currency, timezone]
  );
  const branch = (await client.query(
    `INSERT INTO business_branches (business_id, branch_code, name, city, province, timezone, is_primary)
     VALUES ($1, 'MAIN', $2, $3, $4, $5, true) RETURNING *`,
    [businessId, branchName, city, province, timezone]
  )).rows[0];
  await client.query(
    `INSERT INTO stock_locations (business_id, branch_id, code, name, location_type, is_default)
     VALUES ($1, $2, 'MAIN-FLOOR', 'Main shop floor', 'SHOP_FLOOR', true)`,
    [businessId, branch.id]
  );
  for (const [code, name, dp] of DEFAULT_UNITS) {
    await client.query(
      'INSERT INTO units_of_measure (business_id, code, name, decimal_places) VALUES ($1, $2, $3, $4)',
      [businessId, code, name, dp]
    );
  }
  await client.query(
    `INSERT INTO business_memberships (business_id, user_id, role_code, status, joined_at)
     VALUES ($1, $2, 'OWNER', 'ACTIVE', now())`,
    [businessId, ctx.userId]
  );
  await writeAudit(client, { ...ctx, businessId }, {
    action: 'business.created', entityType: 'business', entityId: businessId, after: business,
  });
  return { business, primaryBranch: branch };
}

module.exports = { bootstrapBusiness, DEFAULT_UNITS };
