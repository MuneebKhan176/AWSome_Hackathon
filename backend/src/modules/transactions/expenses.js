const router = require('express').Router();
const { t, parseBody, parseQuery, parseIdempotencyKey, requireUuidParam } = require('../../platform/http/validate');
const { requireRole } = require('../../platform/tenancy');
const {
  PAYMENT_METHODS,
  EXPENSE_CATEGORIES,
  EXPENSE_STATUSES,
  EXPENSE_PAYMENT_STATUSES,
} = require('./constants');
const svc = require('./service');
const b2b = require('../discover/service');

const createExpenseFields = {
  branch_id: t.uuid({ nullable: true }),
  category: t.enumOf(EXPENSE_CATEGORIES, { required: true }),
  description: t.string(1000, { required: true, min: 2 }),
  amount: t.decimal(15, 4, { required: true, gtZero: true }),
  payment_method: t.enumOf(PAYMENT_METHODS),
  payment_status: t.enumOf(EXPENSE_PAYMENT_STATUSES),
  occurred_at: t.timestamptz(),
  receipt_s3_key: t.string(512, {
    nullable: true,
    pattern: /^[A-Za-z0-9/_.-]+$/,
    patternMessage: 'receipt_s3_key has an invalid format',
  }),
};

const markPaidFields = {
  payment_method: t.enumOf(PAYMENT_METHODS),
};

const cancelFields = {
  reason: t.string(240, { required: true, min: 2 }),
};

const listQuerySchema = {
  branch_id: t.uuid(),
  category: t.enumOf(EXPENSE_CATEGORIES),
  status: t.enumOf(EXPENSE_STATUSES),
  payment_status: t.enumOf(EXPENSE_PAYMENT_STATUSES),
  from: t.timestamptz({ preserveDateOnly: true }),
  to: t.timestamptz({ preserveDateOnly: true }),
  q: t.string(100, { nullable: true }),
};

router.get('/categories', requireRole('OWNER', 'MANAGER'), (req, res) => {
  res.json({ data: EXPENSE_CATEGORIES });
});

router.get('/', requireRole('OWNER', 'MANAGER'), async (req, res) => {
  const parsed = parseQuery(listQuerySchema, req.query);
  res.json(await svc.listTransactions(req.ctx, parsed, 'EXPENSE'));
});

router.get('/:id', requireRole('OWNER', 'MANAGER'), async (req, res) => {
  const id = requireUuidParam(req.params.id);
  res.json({ data: await svc.getTransactionById(req.ctx, id, 'EXPENSE') });
});

router.post('/', requireRole('OWNER', 'MANAGER'), async (req, res) => {
  const idempotencyKey = parseIdempotencyKey(req, {
    required: Boolean(req.app.locals.config?.operations?.idempotencyRequired),
  });
  const { values } = parseBody(createExpenseFields, req.body);
  const { transaction, replayed } = await svc.createExpense(
    req.ctx, values, idempotencyKey, req.app.locals.config
  );
  if (replayed) res.setHeader('Idempotency-Replayed', 'true');
  res.status(replayed ? 200 : 201).json({ data: transaction });
});

router.post('/:id/mark-paid', requireRole('OWNER', 'MANAGER'), async (req, res) => {
  const id = requireUuidParam(req.params.id);
  const hasBody = req.body !== undefined && (typeof req.body !== 'object' || req.body === null || Array.isArray(req.body) || Object.keys(req.body).length > 0);
  const { values } = hasBody ? parseBody(markPaidFields, req.body, { partial: true }) : { values: {} };
  const existing = await svc.getTransactionById(req.ctx, id, 'EXPENSE');
  if (existing.source_channel === 'B2B_PURCHASE') {
    const result = await b2b.updateB2BPayment(req.ctx, id, 'BUYER', {
      payment_status: 'PAID', payment_method: values.payment_method || existing.payment_method,
    });
    return res.json({ data: result.purchase });
  }
  res.json({ data: await svc.markExpensePaid(req.ctx, id, values) });
});

router.post('/:id/cancel', requireRole('OWNER', 'MANAGER'), async (req, res) => {
  const id = requireUuidParam(req.params.id);
  const { values } = parseBody(cancelFields, req.body);
  const existing = await svc.getTransactionById(req.ctx, id, 'EXPENSE');
  if (existing.source_channel === 'B2B_PURCHASE') {
    const result = await b2b.cancelB2B(req.ctx, id, 'BUYER', values.reason);
    return res.json({ data: result.purchase });
  }
  res.json({ data: await svc.cancelExpense(req.ctx, id, values) });
});

module.exports = router;
