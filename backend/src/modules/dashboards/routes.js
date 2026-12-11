const router = require('express').Router();
const { t, parseQuery } = require('../../platform/http/validate');
const { requireRole, ROLES } = require('../../platform/tenancy');
const {
  EXPENSE_CATEGORIES,
  EXPENSE_PAYMENT_STATUSES,
  SALE_PAYMENT_STATUSES,
} = require('../transactions/constants');
const svc = require('./service');

const spendingsQuerySchema = {
  from: t.date(),
  to: t.date(),
  branch_id: t.uuid(),
  category: t.enumOf(EXPENSE_CATEGORIES),
  status: t.enumOf(['RECORDED', 'CANCELLED', 'ALL']),
  payment_status: t.enumOf(EXPENSE_PAYMENT_STATUSES),
};

const ordersQuerySchema = {
  from: t.date(),
  to: t.date(),
  branch_id: t.uuid(),
  status: t.enumOf(['ALL', 'PENDING', 'COMPLETED', 'CANCELLED']),
  payment_status: t.enumOf(SALE_PAYMENT_STATUSES),
};

const earningsQuerySchema = {
  from: t.date(),
  to: t.date(),
  branch_id: t.uuid(),
  status: t.enumOf(['COMPLETED', 'COMPLETED_AND_PENDING']),
  category: t.enumOf(EXPENSE_CATEGORIES),
};

router.get('/spendings', requireRole('OWNER', 'MANAGER'), async (req, res) => {
  const { values } = parseQuery(spendingsQuerySchema, req.query);
  res.json({ data: await svc.getSpendingsDashboard(req.ctx, values) });
});

router.get('/orders', requireRole(...ROLES), async (req, res) => {
  const { values } = parseQuery(ordersQuerySchema, req.query);
  res.json({ data: await svc.getOrdersDashboard(req.ctx, values) });
});

router.get('/earnings', requireRole('OWNER', 'MANAGER'), async (req, res) => {
  const { values } = parseQuery(earningsQuerySchema, req.query);
  res.json({ data: await svc.getEarningsDashboard(req.ctx, values) });
});

module.exports = router;
