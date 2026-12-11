// Business onboarding, "my businesses", current business profile and settings.
const { randomUUID } = require('crypto');
const router = require('express').Router();
const { withTenant, withUser } = require('../../platform/database');
const { writeAudit } = require('../../platform/audit');
const { t, parseBody } = require('../../platform/http/validate');
const { badRequest, notFound } = require('../../platform/http/errors');
const { authenticated, tenant, requireRole } = require('../../platform/tenancy');
const { bootstrapBusiness } = require('./bootstrap');

const MAX_OWNED_BUSINESSES = 10;
const BUSINESS_TYPES = ['RETAIL', 'WHOLESALE', 'RETAIL_WHOLESALE', 'SERVICES', 'OTHER'];

const PHONE_PATTERN = /^(?=(?:.*\d){5,})[+0-9 ()-]{5,32}$/;

const createFields = {
  display_name: t.string(160, { required: true, min: 2 }),
  legal_name: t.string(200, { nullable: true }),
  business_type: t.enumOf(BUSINESS_TYPES),
  default_currency: t.string(3, { transform: 'upper', pattern: /^[A-Z]{3}$/, patternMessage: 'default_currency must be a 3-letter code like PKR' }),
  timezone: t.timezone(),
  branch_name: t.string(120, { min: 2 }),
  city: t.string(100, { nullable: true }),
  province: t.string(100, { nullable: true }),
};

const updateFields = {
  display_name: t.string(160, { min: 2 }),
  legal_name: t.string(200, { nullable: true }),
  business_type: t.enumOf(BUSINESS_TYPES),
  timezone: t.timezone(),
};

const publicPrefFields = {
  public_profile_enabled: t.bool(),
  public_description: t.string(1000, { nullable: true }),
  public_phone: t.string(32, { nullable: true, pattern: PHONE_PATTERN, patternMessage: 'public_phone has an invalid format' }),
  public_email: t.email({ nullable: true }),
  public_whatsapp: t.string(32, { nullable: true, pattern: PHONE_PATTERN, patternMessage: 'public_whatsapp has an invalid format' }),
  public_website: t.url(500, { nullable: true }),
  public_address: t.string(500, { nullable: true }),
  public_city: t.string(100, { nullable: true }),
  qr_s3_key: t.string(512, { nullable: true, pattern: /^[A-Za-z0-9/_.-]+$/, patternMessage: 'qr_s3_key has an invalid format' }),
};

const settingsFields = {
  timezone: t.timezone(),
  locale: t.string(12, { pattern: /^[a-z]{2}(-[A-Z]{2})?$/, patternMessage: 'locale must look like en-PK or ur-PK' }),
  daily_close_time: t.time(),
  default_credit_days: t.int(0, 365),
  default_low_stock_threshold: t.decimal(15, 3),
  allow_negative_stock: t.bool(),
  preferences: t.object(8192),
};

function validateSettingsPreferences(prefs) {
  if (!prefs) return prefs;
  if (Object.prototype.hasOwnProperty.call(prefs, 'prototype')) {
    throw badRequest('preferences contains disallowed keys');
  }
  const known = {};
  for (const key of Object.keys(publicPrefFields)) {
    if (Object.hasOwn(prefs, key)) known[key] = prefs[key];
  }
  if (!Object.keys(known).length) return prefs;
  const { values } = parseBody(publicPrefFields, known, { partial: true });
  return { ...prefs, ...values };
}

// Businesses the signed-in user actively belongs to (no business selected yet).
router.get('/businesses', authenticated, async (req, res) => {
  const rows = await withUser(req.ctx.userId, async (c) => (await c.query(
    `SELECT b.id, b.slug, b.display_name, b.business_type, b.default_currency, b.timezone, b.status,
            m.role_code AS my_role, m.branch_id AS my_branch_id
       FROM business_memberships m JOIN businesses b ON b.id = m.business_id
      WHERE m.user_id = $1 AND m.status = 'ACTIVE'
      ORDER BY b.display_name`,
    [req.ctx.userId]
  )).rows);
  res.json({ data: rows });
});

// Onboarding: creates the business, settings, primary branch, default stock location,
// default units and the caller's OWNER membership in one transaction.
router.post('/businesses', authenticated, async (req, res) => {
  const { values: v } = parseBody(createFields, req.body);
  const businessId = randomUUID();
  const result = await withTenant({ businessId, userId: req.ctx.userId }, async (c) => {
    const owned = (await c.query(
      "SELECT count(*)::int AS n FROM business_memberships WHERE user_id = $1 AND role_code = 'OWNER' AND status = 'ACTIVE'",
      [req.ctx.userId]
    )).rows[0].n;
    if (owned >= MAX_OWNED_BUSINESSES) throw badRequest(`You can own at most ${MAX_OWNED_BUSINESSES} businesses`);
    return bootstrapBusiness(c, req.ctx, {
      businessId,
      displayName: v.display_name,
      legalName: v.legal_name,
      businessType: v.business_type,
      currency: v.default_currency || req.app.locals.config.defaults.currency,
      timezone: v.timezone || req.app.locals.config.defaults.timezone,
      branchName: v.branch_name,
      city: v.city,
      province: v.province,
    });
  });
  res.status(201).json({ data: { ...result.business, my_role: 'OWNER', primary_branch: result.primaryBranch } });
});

router.get('/business', tenant, async (req, res) => {
  const row = await withTenant(req.ctx, async (c) => (await c.query('SELECT * FROM businesses WHERE id = $1', [req.ctx.businessId])).rows[0]);
  if (!row) throw notFound();
  res.json({ data: { ...row, my_role: req.ctx.role, my_branch_id: req.ctx.branchId } });
});

async function patchSingleton(req, { table, keyColumn, fields, entityType, transform }) {
  const { values } = parseBody(fields, req.body, { partial: true });
  if (transform) transform(values);
  return withTenant(req.ctx, async (c) => {
    const before = (await c.query(`SELECT * FROM ${table} WHERE ${keyColumn} = $1 FOR UPDATE`, [req.ctx.businessId])).rows[0];
    if (!before) throw notFound();
    const cols = Object.keys(values);
    if (!cols.length) return before;
    const after = (await c.query(
      `UPDATE ${table} SET ${cols.map((col, i) => `${col} = $${i + 2}`).join(', ')} WHERE ${keyColumn} = $1 RETURNING *`,
      [req.ctx.businessId, ...cols.map((k) => (k === 'preferences' ? JSON.stringify(values[k]) : values[k]))]
    )).rows[0];
    await writeAudit(c, req.ctx, { action: `${entityType}.updated`, entityType, entityId: after.id, before, after });
    return after;
  });
}

router.patch('/business', tenant, requireRole('OWNER'), async (req, res) => {
  res.json({ data: await patchSingleton(req, { table: 'businesses', keyColumn: 'id', fields: updateFields, entityType: 'business' }) });
});

router.get('/business/settings', tenant, async (req, res) => {
  const row = await withTenant(req.ctx, async (c) => (await c.query(
    'SELECT * FROM business_settings WHERE business_id = $1', [req.ctx.businessId]
  )).rows[0]);
  if (!row) throw notFound();
  res.json({ data: row });
});

router.patch('/business/settings', tenant, requireRole('OWNER'), async (req, res) => {
  res.json({
    data: await patchSingleton(req, {
      table: 'business_settings',
      keyColumn: 'business_id',
      fields: settingsFields,
      entityType: 'business_settings',
      transform: (values) => {
        if (values.preferences !== undefined) {
          values.preferences = validateSettingsPreferences(values.preferences);
        }
      },
    }),
  });
});

module.exports = router;
