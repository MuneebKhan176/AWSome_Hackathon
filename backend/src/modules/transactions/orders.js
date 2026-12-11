const router = require('express').Router();
const { t, parseBody, parseQuery, parseIdempotencyKey, requireUuidParam } = require('../../platform/http/validate');
const { requireRole, ROLES } = require('../../platform/tenancy');
const { PAYMENT_METHODS, SALE_STATUSES, SALE_PAYMENT_STATUSES } = require('./constants');
const svc = require('./service');

const PHONE = /^(?=(?:.*\d){5,})[+0-9 ()-]{5,32}$/;

const itemSpec = {
  kind: 'object',
  fields: {
    product_id: t.uuid({ required: true }),
    quantity: t.decimal(15, 3, { required: true, gtZero: true }),
    unit_price: t.decimal(15, 4),
  },
};

const createOrderFields = {
  branch_id: t.uuid({ nullable: true }),
  customer_id: t.uuid({ nullable: true }),
  customer_name: t.string(160, { nullable: true }),
  customer_email: t.email({ nullable: true }),
  customer_phone: t.string(32, { nullable: true, pattern: PHONE, patternMessage: 'customer_phone has an invalid format' }),
  items: t.array(itemSpec, { required: true, minItems: 1, maxItems: 200 }),
  discount: t.decimal(15, 4),
  payment_method: t.enumOf(PAYMENT_METHODS),
  payment_status: t.enumOf(['UNPAID', 'PARTIAL', 'PAID']),
  transaction_status: t.enumOf(['PENDING', 'COMPLETED']),
  description: t.string(1000, { nullable: true }),
  occurred_at: t.timestamptz(),
};

const completeFields = {
  payment_method: t.enumOf(PAYMENT_METHODS),
  payment_status: t.enumOf(['UNPAID', 'PARTIAL', 'PAID']),
};

const paymentFields = {
  payment_status: t.enumOf(SALE_PAYMENT_STATUSES, { required: true }),
  payment_method: t.enumOf(PAYMENT_METHODS),
};

const cancelFields = {
  reason: t.string(240, { required: true, min: 2 }),
  payment_status: t.enumOf(SALE_PAYMENT_STATUSES),
};

const listQuerySchema = {
  branch_id: t.uuid(),
  customer_id: t.uuid(),
  status: t.enumOf(SALE_STATUSES),
  payment_status: t.enumOf(SALE_PAYMENT_STATUSES),
  from: t.timestamptz({ preserveDateOnly: true }),
  to: t.timestamptz({ preserveDateOnly: true }),
  q: t.string(100, { nullable: true }),
};

router.get('/', requireRole(...ROLES), async (req, res) => {
  const parsed = parseQuery(listQuerySchema, req.query);
  res.json(await svc.listTransactions(req.ctx, parsed, 'SALE'));
});

router.get('/:id', requireRole(...ROLES), async (req, res) => {
  const id = requireUuidParam(req.params.id);
  res.json({ data: await svc.getTransactionById(req.ctx, id, 'SALE') });
});

router.post('/', requireRole('OWNER', 'MANAGER', 'CASHIER'), async (req, res) => {
  const idempotencyKey = parseIdempotencyKey(req, {
    required: Boolean(req.app.locals.config?.operations?.idempotencyRequired),
  });
  const { values } = parseBody(createOrderFields, req.body);
  const { transaction, replayed } = await svc.createOrder(
    req.ctx, values, idempotencyKey, req.app.locals.config
  );
  if (replayed) res.setHeader('Idempotency-Replayed', 'true');
  res.status(replayed ? 200 : 201).json({ data: transaction });
});

router.post('/:id/complete', requireRole('OWNER', 'MANAGER', 'CASHIER'), async (req, res) => {
  const id = requireUuidParam(req.params.id);
  const hasBody = req.body !== undefined && (typeof req.body !== 'object' || req.body === null || Array.isArray(req.body) || Object.keys(req.body).length > 0);
  const { values } = hasBody ? parseBody(completeFields, req.body, { partial: true }) : { values: {} };
  res.json({ data: await svc.completeOrder(req.ctx, id, values) });
});

router.post('/:id/payment', requireRole('OWNER', 'MANAGER', 'CASHIER'), async (req, res) => {
  const id = requireUuidParam(req.params.id);
  const { values } = parseBody(paymentFields, req.body);
  res.json({ data: await svc.recordOrderPayment(req.ctx, id, values) });
});

router.post('/:id/cancel', requireRole('OWNER', 'MANAGER', 'CASHIER'), async (req, res) => {
  const id = requireUuidParam(req.params.id);
  const { values } = parseBody(cancelFields, req.body);
  res.json({ data: await svc.cancelOrder(req.ctx, id, values) });
});

module.exports = router;
