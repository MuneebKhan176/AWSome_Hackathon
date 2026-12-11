const router = require('express').Router();
const { t, parseQuery, requireUuidParam } = require('../../platform/http/validate');
const { requireRole, ROLES } = require('../../platform/tenancy');
const {
  TRANSACTION_TYPES,
  EXPENSE_CATEGORIES,
  SALE_STATUSES,
  EXPENSE_STATUSES,
  SALE_PAYMENT_STATUSES,
  PAYMENT_APPROVAL_STATUSES,
} = require('./constants');
const svc = require('./service');

const ALL_STATUSES = [...new Set([...SALE_STATUSES, ...EXPENSE_STATUSES])];

const listQuerySchema = {
  type: t.enumOf(TRANSACTION_TYPES),
  branch_id: t.uuid(),
  customer_id: t.uuid(),
  category: t.enumOf(EXPENSE_CATEGORIES),
  status: t.enumOf(ALL_STATUSES),
  payment_status: t.enumOf(SALE_PAYMENT_STATUSES),
  payment_approval_status: t.enumOf(PAYMENT_APPROVAL_STATUSES),
  payment_account_id: t.string(64),
  from: t.timestamptz({ preserveDateOnly: true }),
  to: t.timestamptz({ preserveDateOnly: true }),
  q: t.string(100, { nullable: true }),
};

router.get('/', requireRole(...ROLES), async (req, res) => {
  const parsed = parseQuery(listQuerySchema, req.query);
  res.json(await svc.listTransactions(req.ctx, parsed, null));
});

router.get('/:id', requireRole(...ROLES), async (req, res) => {
  const id = requireUuidParam(req.params.id);
  res.json({ data: await svc.getTransactionById(req.ctx, id, null) });
});

module.exports = router;
