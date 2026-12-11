// Business onboarding, "my businesses", current business profile and settings.
const { randomUUID } = require('crypto');
const router = require('express').Router();
const { withTenant, withUser } = require('../../platform/database');
const { writeAudit } = require('../../platform/audit');
const { t, parseBody, parseQuery, requireUuidParam } = require('../../platform/http/validate');
const { badRequest, conflict, notFound } = require('../../platform/http/errors');
const { authenticated, tenant, requireRole } = require('../../platform/tenancy');
const { assertTenantKey } = require('../../platform/storage/s3');
const { WALLET_PROVIDERS } = require('../transactions/constants');
const { bootstrapBusiness } = require('./bootstrap');

const MAX_OWNED_BUSINESSES = 10;
const MAX_PAYMENT_ACCOUNTS = 25;
const BUSINESS_TYPES = ['RETAIL', 'WHOLESALE', 'RETAIL_WHOLESALE', 'SERVICES', 'OTHER'];

const PHONE_PATTERN = /^(?=(?:.*\d){5,})[+0-9 ()-]{5,32}$/;
const ACCOUNT_NUM_PATTERN = /^[A-Za-z0-9 +()-]{4,64}$/;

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
  logo_s3_key: t.string(512, { nullable: true, pattern: /^[A-Za-z0-9/_.-]+$/, patternMessage: 'logo_s3_key has an invalid format' }),
};

const paymentAccountFields = {
  label: t.string(80, { required: true, min: 2 }),
  provider: t.enumOf(WALLET_PROVIDERS, { required: true }),
  account_title: t.string(120, { required: true, min: 2 }),
  account_number: t.string(64, { required: true, min: 4, pattern: ACCOUNT_NUM_PATTERN, patternMessage: 'account_number may use letters, digits, spaces, +, -, ()' }),
  instructions: t.string(240, { nullable: true }),
  is_active: t.bool(),
};

const storedPaymentAccountFields = {
  id: t.uuid({ required: true }),
  ...paymentAccountFields,
  created_at: t.string(64, { nullable: true }),
};

const focalUsersFields = {
  user_ids: t.array(t.uuid(), { required: true, maxItems: 50 }),
};

const settingsFields = {
  timezone: t.timezone(),
  locale: t.string(12, { pattern: /^[a-z]{2}(-[A-Z]{2})?$/, patternMessage: 'locale must look like en-PK or ur-PK' }),
  daily_close_time: t.time(),
  default_credit_days: t.int(0, 365),
  default_low_stock_threshold: t.decimal(15, 3),
  allow_negative_stock: t.bool(),
  preferences: t.object(32768),
};

function validateSettingsPreferences(prefs, businessId) {
  if (!prefs) return prefs;
  if (Object.prototype.hasOwnProperty.call(prefs, 'prototype')) {
    throw badRequest('preferences contains disallowed keys');
  }
  const next = { ...prefs };
  const known = {};
  for (const key of Object.keys(publicPrefFields)) {
    if (Object.hasOwn(prefs, key)) known[key] = prefs[key];
  }
  if (Object.keys(known).length) {
    Object.assign(next, parseBody(publicPrefFields, known, { partial: true }).values);
  }
  if (next.logo_s3_key) {
    const checked = assertTenantKey(businessId, next.logo_s3_key, ['logos']);
    if (!/\.(png|jpg)$/i.test(checked.key)) {
      throw badRequest('Business logo must be a PNG or JPEG image');
    }
    next.logo_s3_key = checked.key;
  }
  if (Object.hasOwn(prefs, 'payment_accounts')) {
    const { values } = parseBody({
      payment_accounts: t.array({ kind: 'object', fields: storedPaymentAccountFields }, { maxItems: MAX_PAYMENT_ACCOUNTS }),
    }, { payment_accounts: prefs.payment_accounts });
    next.payment_accounts = values.payment_accounts;
  }
  if (Object.hasOwn(prefs, 'payment_focal_user_ids')) {
    const { values } = parseBody({
      payment_focal_user_ids: t.array(t.uuid(), { maxItems: 50 }),
    }, { payment_focal_user_ids: prefs.payment_focal_user_ids });
    next.payment_focal_user_ids = [...new Set(values.payment_focal_user_ids)];
  }
  return next;
}

// Businesses the signed-in user actively belongs to (no business selected yet).
router.get('/businesses', authenticated, async (req, res) => {
  const rows = await withUser(req.ctx.userId, async (c) => (await c.query(
    `SELECT b.id, b.slug, b.display_name, b.business_type, b.default_currency, b.timezone, b.status,
            m.role_code AS my_role, m.branch_id AS my_branch_id,
            s.preferences->>'logo_s3_key' AS logo_s3_key
       FROM business_memberships m
       JOIN businesses b ON b.id = m.business_id
       LEFT JOIN business_settings s ON s.business_id = b.id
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
  const result = await withTenant(req.ctx, async (c) => {
    const row = (await c.query('SELECT * FROM businesses WHERE id = $1', [req.ctx.businessId])).rows[0];
    if (!row) return null;
    const s = (await c.query('SELECT preferences FROM business_settings WHERE business_id = $1', [req.ctx.businessId])).rows[0];
    const focals = Array.isArray(s?.preferences?.payment_focal_user_ids) ? s.preferences.payment_focal_user_ids : [];
    const canApprove = req.ctx.role === 'OWNER' || focals.includes(req.ctx.userId);
    return {
      ...row,
      my_role: req.ctx.role,
      my_branch_id: req.ctx.branchId,
      my_can_approve_payments: canApprove,
      logo_s3_key: s?.preferences?.logo_s3_key || null,
    };
  });
  if (!result) throw notFound();
  res.json({ data: result });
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
          values.preferences = validateSettingsPreferences(values.preferences, req.ctx.businessId);
        }
      },
    }),
  });
});

// ── Phase 06 · Store Wallet / Bank Payment Accounts & Focal Approvers ────────
const normAccountNum = (s) => String(s).replace(/[\s()-]/g, '').toUpperCase();

router.get('/business/payment-accounts', tenant, async (req, res) => {
  const { values } = parseQuery({ include_inactive: { kind: 'boolString' } }, req.query);
  const accounts = await withTenant(req.ctx, async (c) => {
    const row = (await c.query('SELECT preferences FROM business_settings WHERE business_id = $1', [req.ctx.businessId])).rows[0];
    const list = Array.isArray(row?.preferences?.payment_accounts) ? row.preferences.payment_accounts : [];
    return values.include_inactive ? list : list.filter((a) => a.is_active !== false);
  });
  res.json({ data: accounts });
});

router.post('/business/payment-accounts', tenant, requireRole('OWNER'), async (req, res) => {
  const { values } = parseBody(paymentAccountFields, req.body);
  const created = await withTenant(req.ctx, async (c) => {
    const settings = (await c.query('SELECT * FROM business_settings WHERE business_id = $1 FOR UPDATE', [req.ctx.businessId])).rows[0];
    if (!settings) throw notFound();
    const prefs = settings.preferences || {};
    const existing = Array.isArray(prefs.payment_accounts) ? prefs.payment_accounts : [];
    if (existing.length >= MAX_PAYMENT_ACCOUNTS) {
      throw badRequest(`You can add at most ${MAX_PAYMENT_ACCOUNTS} payment accounts`);
    }
    const normNew = normAccountNum(values.account_number);
    if (existing.some((a) => a.provider === values.provider && normAccountNum(a.account_number) === normNew)) {
      throw conflict('An account with this provider and number already exists');
    }
    const account = {
      id: randomUUID(),
      label: values.label,
      provider: values.provider,
      account_title: values.account_title,
      account_number: values.account_number,
      instructions: values.instructions ?? null,
      is_active: values.is_active ?? true,
      created_at: new Date().toISOString(),
    };
    const nextPrefs = { ...prefs, payment_accounts: [...existing, account] };
    const after = (await c.query(
      'UPDATE business_settings SET preferences = $2 WHERE business_id = $1 RETURNING *',
      [req.ctx.businessId, JSON.stringify(nextPrefs)]
    )).rows[0];
    await writeAudit(c, req.ctx, {
      action: 'business_payment_account.created',
      entityType: 'business_settings',
      entityId: after.id,
      before: settings,
      after,
    });
    return account;
  });
  res.status(201).json({ data: created });
});

router.patch('/business/payment-accounts/:accountId', tenant, requireRole('OWNER'), async (req, res) => {
  const accountId = requireUuidParam(req.params.accountId, 'accountId');
  const { values } = parseBody(paymentAccountFields, req.body, { partial: true });
  const updated = await withTenant(req.ctx, async (c) => {
    const settings = (await c.query('SELECT * FROM business_settings WHERE business_id = $1 FOR UPDATE', [req.ctx.businessId])).rows[0];
    if (!settings) throw notFound();
    const prefs = settings.preferences || {};
    const existing = Array.isArray(prefs.payment_accounts) ? prefs.payment_accounts : [];
    const idx = existing.findIndex((a) => a.id === accountId);
    if (idx === -1) throw notFound('Payment account not found');
    const current = existing[idx];
    const nextAccount = { ...current, ...values };
    const normNext = normAccountNum(nextAccount.account_number);
    if (existing.some((a) => a.id !== accountId && a.provider === nextAccount.provider && normAccountNum(a.account_number) === normNext)) {
      throw conflict('Another account with this provider and number already exists');
    }
    const nextList = existing.map((a, i) => (i === idx ? nextAccount : a));
    const nextPrefs = { ...prefs, payment_accounts: nextList };
    const after = (await c.query(
      'UPDATE business_settings SET preferences = $2 WHERE business_id = $1 RETURNING *',
      [req.ctx.businessId, JSON.stringify(nextPrefs)]
    )).rows[0];
    await writeAudit(c, req.ctx, {
      action: 'business_payment_account.updated',
      entityType: 'business_settings',
      entityId: after.id,
      before: settings,
      after,
    });
    return nextAccount;
  });
  res.json({ data: updated });
});

router.get('/business/payment-focals', tenant, async (req, res) => {
  const result = await withTenant(req.ctx, async (c) => {
    const row = (await c.query('SELECT preferences FROM business_settings WHERE business_id = $1', [req.ctx.businessId])).rows[0];
    const focalUserIds = Array.isArray(row?.preferences?.payment_focal_user_ids)
      ? row.preferences.payment_focal_user_ids
      : [];
    const focalUsers = focalUserIds.length
      ? (await c.query(
          `SELECT m.user_id, m.role_code, u.full_name, u.email
             FROM business_memberships m
             JOIN app_users u ON u.id = m.user_id
            WHERE m.business_id = $1 AND m.status = 'ACTIVE' AND m.user_id = ANY($2::uuid[])`,
          [req.ctx.businessId, focalUserIds]
        )).rows
      : [];
    return {
      focal_user_ids: focalUserIds,
      focal_users: focalUsers,
      can_current_user_approve: req.ctx.role === 'OWNER' || focalUserIds.includes(req.ctx.userId),
    };
  });
  res.json({ data: result });
});

router.put('/business/payment-focals', tenant, requireRole('OWNER'), async (req, res) => {
  const { values } = parseBody(focalUsersFields, req.body);
  const uniqueUserIds = [...new Set(values.user_ids)];
  const result = await withTenant(req.ctx, async (c) => {
    if (uniqueUserIds.length) {
      const valid = (await c.query(
        `SELECT user_id FROM business_memberships
          WHERE business_id = $1 AND status = 'ACTIVE' AND user_id = ANY($2::uuid[])`,
        [req.ctx.businessId, uniqueUserIds]
      )).rows;
      if (valid.length !== uniqueUserIds.length) {
        throw badRequest('All focal approvers must be active members of this business');
      }
    }
    const settings = (await c.query('SELECT * FROM business_settings WHERE business_id = $1 FOR UPDATE', [req.ctx.businessId])).rows[0];
    if (!settings) throw notFound();
    const nextPrefs = { ...(settings.preferences || {}), payment_focal_user_ids: uniqueUserIds };
    const after = (await c.query(
      'UPDATE business_settings SET preferences = $2 WHERE business_id = $1 RETURNING *',
      [req.ctx.businessId, JSON.stringify(nextPrefs)]
    )).rows[0];
    await writeAudit(c, req.ctx, {
      action: 'business_payment_focals.updated',
      entityType: 'business_settings',
      entityId: after.id,
      before: settings,
      after,
    });
    return {
      focal_user_ids: uniqueUserIds,
      can_current_user_approve: true,
    };
  });
  res.json({ data: result });
});

module.exports = router;
