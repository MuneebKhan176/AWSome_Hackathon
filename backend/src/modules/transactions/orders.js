const router = require('express').Router();
const { t, parseBody, parseQuery, parseIdempotencyKey, requireUuidParam } = require('../../platform/http/validate');
const { requireRole, ROLES } = require('../../platform/tenancy');
const {
  PAYMENT_METHODS,
  PAYMENT_APPROVAL_STATUSES,
  SALE_STATUSES,
  SALE_PAYMENT_STATUSES,
} = require('./constants');
const svc = require('./service');
const b2b = require('../discover/service');
const { badRequest } = require('../../platform/http/errors');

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
  payment_account_id: t.uuid({ nullable: true }),
  payment_proof_s3_key: t.string(512, { nullable: true }),
  description: t.string(1000, { nullable: true }),
  occurred_at: t.timestamptz(),
};

const approvePaymentFields = {
  note: t.string(240, { nullable: true }),
};

const rejectPaymentFields = {
  reason: t.string(240, { required: true, min: 2 }),
};

const resubmitPaymentFields = {
  payment_account_id: t.uuid(),
  payment_proof_s3_key: t.string(512, { required: true }),
};

const completeFields = {
  payment_method: t.enumOf(PAYMENT_METHODS),
  payment_status: t.enumOf(['UNPAID', 'PARTIAL', 'PAID']),
};

const paymentFields = {
  payment_status: t.enumOf(SALE_PAYMENT_STATUSES, { required: true }),
  payment_method: t.enumOf(PAYMENT_METHODS),
};

const fulfillmentFields = {
  fulfillment_status: t.enumOf(['PROCESSING', 'SHIPPED', 'DELIVERED'], { required: true }),
  fulfillment_tracking_no: t.string(100, { nullable: true }),
  fulfillment_note: t.string(240, { nullable: true }),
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
  payment_approval_status: t.enumOf(PAYMENT_APPROVAL_STATUSES),
  payment_account_id: t.uuid(),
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
  const existing = await svc.getTransactionById(req.ctx, id, 'SALE');
  if (existing.source_channel === 'B2B_SALE') {
    if (!['UNPAID', 'PAID'].includes(values.payment_status)) throw badRequest('B2B purchases support only PAID or UNPAID payment states');
    const result = await b2b.updateB2BPayment(req.ctx, id, 'SELLER', values);
    return res.json({ data: result.sale });
  }
  res.json({ data: await svc.recordOrderPayment(req.ctx, id, values) });
});

router.post('/:id/cancel', requireRole('OWNER', 'MANAGER', 'CASHIER'), async (req, res) => {
  const id = requireUuidParam(req.params.id);
  const { values } = parseBody(cancelFields, req.body);
  const existing = await svc.getTransactionById(req.ctx, id, 'SALE');
  if (existing.source_channel === 'B2B_SALE') {
    const result = await b2b.cancelB2B(req.ctx, id, 'SELLER', values.reason);
    return res.json({ data: result.sale });
  }
  res.json({ data: await svc.cancelOrder(req.ctx, id, values) });
});

router.post('/:id/fulfillment', requireRole('OWNER', 'MANAGER', 'CASHIER'), async (req, res) => {
  const id = requireUuidParam(req.params.id);
  const { values } = parseBody(fulfillmentFields, req.body);
  const { withTenant } = require('../../platform/database');
  const { writeAudit } = require('../../platform/audit');
  const { conflict, notFound } = require('../../platform/http/errors');
  const updated = await withTenant(req.ctx, async (c) => {
    const before = (await c.query('SELECT * FROM business_transactions WHERE business_id = $1 AND id = $2 AND type = \'SALE\' FOR UPDATE', [req.ctx.businessId, id])).rows[0];
    if (!before || (req.ctx.branchId && before.branch_id !== req.ctx.branchId)) throw notFound();
    if (before.transaction_status !== 'COMPLETED' || before.payment_status !== 'PAID') throw conflict('Only paid, completed orders can move through fulfillment');
    const ranks = { NOT_STARTED: 0, PROCESSING: 1, SHIPPED: 2, DELIVERED: 3 };
    if (ranks[values.fulfillment_status] < ranks[before.fulfillment_status || 'NOT_STARTED']) throw conflict('Fulfillment status cannot move backwards');
    const after = (await c.query('UPDATE business_transactions SET fulfillment_status = $3, fulfillment_tracking_no = $4, fulfillment_note = $5, fulfillment_updated_at = now() WHERE business_id = $1 AND id = $2 RETURNING *', [req.ctx.businessId, id, values.fulfillment_status, values.fulfillment_tracking_no ?? null, values.fulfillment_note ?? null])).rows[0];
    await writeAudit(c, req.ctx, { action: 'order.fulfillment_updated', entityType: 'business_transaction', entityId: id, before, after });
    return after;
  });
  res.json({ data: updated });
});

router.post('/:id/approve-payment', requireRole(...ROLES), async (req, res) => {
  const id = requireUuidParam(req.params.id);
  const hasBody = req.body !== undefined && (typeof req.body !== 'object' || req.body === null || Array.isArray(req.body) || Object.keys(req.body).length > 0);
  const { values } = hasBody ? parseBody(approvePaymentFields, req.body, { partial: true }) : { values: {} };
  res.json({ data: await svc.approveOrderPayment(req.ctx, id, values) });
});

router.post('/:id/reject-payment', requireRole(...ROLES), async (req, res) => {
  const id = requireUuidParam(req.params.id);
  const { values } = parseBody(rejectPaymentFields, req.body);
  res.json({ data: await svc.rejectOrderPayment(req.ctx, id, values) });
});

router.post('/:id/resubmit-payment', requireRole('OWNER', 'MANAGER', 'CASHIER'), async (req, res) => {
  const id = requireUuidParam(req.params.id);
  const { values } = parseBody(resubmitPaymentFields, req.body);
  res.json({ data: await svc.resubmitOrderPayment(req.ctx, id, values) });
});

module.exports = router;
