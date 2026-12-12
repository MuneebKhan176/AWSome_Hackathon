const router = require('express').Router();
const { t, parseBody, parseQuery, parseIdempotencyKey, requireUuidParam } = require('../../platform/http/validate');
const { PAYMENT_METHODS } = require('../transactions/constants');
const svc = require('./service');

const BUSINESS_TYPES = ['RETAIL', 'WHOLESALE', 'RETAIL_WHOLESALE', 'SERVICES', 'OTHER'];

router.get('/businesses', async (req, res) => {
  const parsed = parseQuery({
    q: t.string(100, { nullable: true }),
    business_type: t.enumOf(BUSINESS_TYPES, { nullable: true }),
  }, req.query);
  res.json(await svc.listBusinesses(req.ctx, {
    q: parsed.values.q || '',
    business_type: parsed.values.business_type || null,
    limit: parsed.limit,
    offset: parsed.offset,
  }));
});

router.get('/businesses/:id/products', async (req, res) => {
  const businessId = requireUuidParam(req.params.id);
  const parsed = parseQuery({ q: t.string(100, { nullable: true }) }, req.query);
  res.json(await svc.listBusinessProducts(req.ctx, businessId, {
    q: parsed.values.q || '',
    limit: parsed.limit,
    offset: parsed.offset,
  }));
});

router.post('/purchases', async (req, res) => {
  const { values } = parseBody({
    seller_business_id: t.uuid({ required: true }),
    branch_id: t.uuid({ nullable: true }),
    items: t.array({
      kind: 'object',
      fields: {
        product_id: t.uuid({ required: true }),
        quantity: t.decimal(15, 3, { required: true, gtZero: true }),
      },
    }, { required: true, minItems: 1, maxItems: 100 }),
    payment_method: t.enumOf(PAYMENT_METHODS, { required: true }),
    payment_status: t.enumOf(['UNPAID', 'PAID'], { required: true }),
  }, req.body);
  const idempotencyKey = parseIdempotencyKey(req, { required: true });
  const result = await svc.purchaseStock(req.ctx, values, idempotencyKey);
  if (result.replayed) res.setHeader('Idempotency-Replayed', 'true');
  res.status(result.replayed ? 200 : 201).json({ data: result });
});

router.get('/purchases', async (req, res) => {
  const parsed = parseQuery({}, req.query);
  res.json(await svc.listPurchases(req.ctx, {
    limit: parsed.limit,
    offset: parsed.offset,
  }));
});

const cancelFields = { reason: t.string(240, { required: true, min: 2 }) };
const paymentFields = {
  payment_status: t.enumOf(['UNPAID', 'PAID'], { required: true }),
  payment_method: t.enumOf(PAYMENT_METHODS, { required: true }),
};

router.post('/purchases/:id/cancel', async (req, res) => {
  const id = requireUuidParam(req.params.id);
  const { values } = parseBody(cancelFields, req.body);
  res.json({ data: await svc.cancelB2B(req.ctx, id, 'BUYER', values.reason) });
});

router.post('/sales/:id/cancel', async (req, res) => {
  const id = requireUuidParam(req.params.id);
  const { values } = parseBody(cancelFields, req.body);
  res.json({ data: await svc.cancelB2B(req.ctx, id, 'SELLER', values.reason) });
});

router.post('/purchases/:id/payment', async (req, res) => {
  const id = requireUuidParam(req.params.id);
  const { values } = parseBody(paymentFields, req.body);
  res.json({ data: await svc.updateB2BPayment(req.ctx, id, 'BUYER', values) });
});

router.post('/sales/:id/payment', async (req, res) => {
  const id = requireUuidParam(req.params.id);
  const { values } = parseBody(paymentFields, req.body);
  res.json({ data: await svc.updateB2BPayment(req.ctx, id, 'SELLER', values) });
});

module.exports = router;
