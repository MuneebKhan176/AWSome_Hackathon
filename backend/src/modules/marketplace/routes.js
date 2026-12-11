const express = require('express');
const router = express.Router();
const { customerAuthenticated } = require('../../platform/tenancy');
const { t, parseBody, parseQuery, parseIdempotencyKey, requireUuidParam } = require('../../platform/http/validate');
const { badRequest, notFound } = require('../../platform/http/errors');
const { createPresignedUpload, uploadBufferToS3, createPresignedView } = require('../../platform/storage/s3');
const { withUser, withTenant } = require('../../platform/database');
const svc = require('./service');

router.use(...customerAuthenticated);

const paging = (req, schema = {}) => parseQuery(schema, req.query);
const profileKeys = [
  'public_phone', 'public_email', 'public_whatsapp', 'public_website',
  'public_address', 'public_city', 'public_description',
];

async function requireStore(req) {
  const store = await svc.findPublicBusiness(req.ctx.userId, req.params.slug);
  if (!store) throw notFound('Store not found or not publicly listed');
  return store;
}

router.get('/dashboard', async (req, res) => {
  const [directory, totals] = await Promise.all([
    svc.listPublicBusinesses(req.ctx, { q: null, limit: 6, offset: 0 }),
    withUser(req.ctx.userId, async (c) => (await c.query(
      `SELECT
         (SELECT count(*)::int FROM businesses b JOIN business_settings s ON s.business_id = b.id
           WHERE b.status = 'ACTIVE' AND COALESCE(s.preferences->>'public_profile_enabled', 'false') = 'true') AS store_count,
         (SELECT count(*)::int FROM products p JOIN business_settings s ON s.business_id = p.business_id
           WHERE p.is_active = true AND COALESCE(s.preferences->>'public_profile_enabled', 'false') = 'true') AS product_count,
         (SELECT count(*)::int FROM businesses b JOIN business_settings s ON s.business_id = b.id
           WHERE b.status = 'ACTIVE' AND COALESCE(s.preferences->>'public_profile_enabled', 'false') = 'true'
             AND b.created_at >= now() - interval '30 days') AS new_store_count`
    )).rows[0]),
  ]);
  res.json({ data: { ...totals, recently_registered: directory.data } });
});

router.get('/businesses', async (req, res) => {
  const parsed = paging(req, { q: t.string(100, { nullable: true }) });
  const result = await svc.listPublicBusinesses(req.ctx, {
    q: parsed.values.q || null, limit: parsed.limit, offset: parsed.offset,
  });
  const data = await Promise.all((result.data || []).map(async (b) => {
    let logoUrl = null;
    if (b.logo_s3_key) {
      try {
        logoUrl = (await createPresignedView(req.app, { ...req.ctx, businessId: b.id, role: 'CUSTOMER' }, b.logo_s3_key)).view_url;
      } catch {
        logoUrl = null;
      }
    }
    const { logo_s3_key: _ignored, ...rest } = b;
    return { ...rest, logo_url: logoUrl };
  }));
  res.json({ ...result, data });
});

router.get('/businesses/:slug', async (req, res) => {
  const store = await requireStore(req);
  const prefs = store.preferences || {};
  const paymentAccounts = Array.isArray(prefs.payment_accounts)
    ? prefs.payment_accounts.filter((a) => a && a.is_active !== false).map((a) => ({
        id: a.id,
        label: a.label,
        provider: a.provider,
        account_title: a.account_title,
        account_number: a.account_number,
        instructions: a.instructions || null,
      }))
    : [];
  const publicProfile = Object.fromEntries(profileKeys
    .filter((key) => Object.hasOwn(prefs, key))
    .map((key) => [key, prefs[key]]));
  let logoUrl = null;
  if (prefs.logo_s3_key) {
    try {
      logoUrl = (await createPresignedView(req.app, { ...req.ctx, businessId: store.id, role: 'CUSTOMER' }, prefs.logo_s3_key)).view_url;
    } catch {
      logoUrl = null;
    }
  }
  res.json({ data: {
    id: store.id,
    slug: store.slug,
    display_name: store.display_name,
    business_type: store.business_type,
    default_currency: store.default_currency,
    created_at: store.created_at,
    logo_url: logoUrl,
    public_profile: publicProfile,
    payment_accounts: paymentAccounts,
  } });
});

router.get('/businesses/:slug/support', async (req, res) => {
  const store = await requireStore(req);
  const setting = await withUser(req.ctx.userId, async (client) => (await client.query(
    'SELECT bot_enabled, policy_source_type FROM business_support_settings WHERE business_id = $1',
    [store.id]
  )).rows[0] || null);
  res.json({ data: {
    enabled: Boolean(setting?.bot_enabled),
    source_type: setting?.bot_enabled ? setting.policy_source_type : null,
  } });
});

router.get('/businesses/:slug/products', async (req, res) => {
  const store = await requireStore(req);
  const parsed = paging(req, { q: t.string(100, { nullable: true }) });
  res.json(await svc.getStoreProducts(req.ctx, store.id, {
    q: parsed.values.q || null, limit: parsed.limit, offset: parsed.offset,
  }));
});

router.post('/businesses/:slug/product-images', async (req, res) => {
  const store = await requireStore(req);
  const { values } = parseBody({
    product_ids: t.array(t.uuid(), { required: true, minItems: 1, maxItems: 50 }),
  }, req.body);
  const products = await withTenant({ ...req.ctx, businessId: store.id }, async (c) => (await c.query(
    'SELECT id, image_s3_key FROM products WHERE business_id = $1 AND id = ANY($2::uuid[]) AND is_active = true',
    [store.id, [...new Set(values.product_ids)]]
  )).rows);
  const urls = {};
  await Promise.all(products.filter((p) => p.image_s3_key).map(async (product) => {
    const view = await createPresignedView(req.app, {
      ...req.ctx, businessId: store.id, role: 'CUSTOMER',
    }, product.image_s3_key);
    urls[product.id] = view.view_url;
  }));
  res.json({ data: { urls } });
});

router.post('/businesses/:slug/payment-proof-upload', async (req, res) => {
  const store = await requireStore(req);
  const { values } = parseBody({
    content_type: t.string(100, { required: true, transform: 'lower' }),
    file_size: t.int(1, 10 * 1024 * 1024, { required: true }),
  }, req.body);
  const result = await createPresignedUpload(req.app, {
    ...req.ctx, businessId: store.id, role: 'CUSTOMER',
  }, {
    purpose: 'PAYMENT_PROOF',
    contentType: values.content_type,
    fileSize: values.file_size,
  });
  res.status(201).json({ data: result });
});

router.post('/businesses/:slug/payment-proof-upload/raw',
  express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '11mb' }),
  async (req, res) => {
    const store = await requireStore(req);
    const contentType = (req.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!Buffer.isBuffer(req.body) || req.body.length < 1) {
      throw badRequest('Payment screenshot file is required');
    }
    const result = await uploadBufferToS3(req.app, {
      ...req.ctx, businessId: store.id, role: 'CUSTOMER',
    }, { purpose: 'PAYMENT_PROOF', contentType, buffer: req.body });
    res.status(201).json({ data: result });
  });

router.post('/businesses/:slug/orders', async (req, res) => {
  const store = await requireStore(req);
  const { values } = parseBody({
    items: t.array({
      kind: 'object',
      fields: {
        product_id: t.uuid({ required: true }),
        quantity: t.decimal(15, 3, { required: true, gtZero: true }),
      },
    }, { required: true, minItems: 1, maxItems: 100 }),
    payment_account_id: t.uuid({ required: true }),
    payment_proof_s3_key: t.string(512, { required: true, min: 1 }),
    description: t.string(1000, { nullable: true }),
  }, req.body);
  const idempotencyKey = parseIdempotencyKey(req, { required: true });
  const result = await svc.createMarketplaceOrder(req.ctx, store, values, idempotencyKey);
  if (result.replayed) res.setHeader('Idempotency-Replayed', 'true');
  res.status(result.replayed ? 200 : 201).json({ data: result.transaction });
});

router.get('/orders', async (req, res) => {
  const parsed = paging(req);
  res.json(await svc.listCustomerOrders(req.ctx, {
    limit: parsed.limit, offset: parsed.offset,
  }));
});

router.get('/orders/:id', async (req, res) => {
  const id = requireUuidParam(req.params.id);
  res.json({ data: await svc.getCustomerOrder(req.ctx, id) });
});

router.get('/businesses/:slug/products/:productId/reviews', async (req, res) => {
  const store = await requireStore(req);
  const productId = requireUuidParam(req.params.productId, 'productId');
  res.json({ data: await svc.listProductReviews(req.ctx, store.id, productId) });
});

router.post('/orders/:orderId/reviews', async (req, res) => {
  const orderId = requireUuidParam(req.params.orderId, 'orderId');
  const { values } = parseBody({
    business_id: t.uuid({ required: true }),
    product_id: t.uuid({ required: true }),
    rating: t.int(1, 5, { required: true }),
    review_text: t.string(2000, { required: true, min: 5 }),
  }, req.body);
  const business = await withUser(req.ctx.userId, async (c) => (await c.query(
    `SELECT b.id FROM businesses b JOIN business_settings s ON s.business_id = b.id
      WHERE b.id = $1 AND b.status = 'ACTIVE'
        AND COALESCE(s.preferences->>'public_profile_enabled', 'false') = 'true'`,
    [values.business_id]
  )).rows[0]);
  if (!business) throw notFound('Store not found');
  const review = await svc.createProductReview(req.ctx, business.id, orderId, values);
  res.status(201).json({ data: review });
});

module.exports = router;
