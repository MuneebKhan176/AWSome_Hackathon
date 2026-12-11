const router = require('express').Router();
const { customerAuthenticated } = require('../../platform/tenancy');
const { t, parseBody, parseQuery, requireUuidParam } = require('../../platform/http/validate');
const svc = require('./service');

router.use(...customerAuthenticated);

router.get('/conversations', async (req, res) => {
  res.json({ data: await svc.listCustomerConversations(req.ctx) });
});

router.post('/conversations', async (req, res) => {
  const parsed = parseBody({
    business_id: t.uuid({ nullable: true }),
    mode: t.enumOf(['POLICY', 'GENERAL']),
    order_id: t.uuid({ nullable: true }),
    subject: t.string(200, { nullable: true }),
    message: t.string(4000, { required: true, min: 2 }),
  }, req.body);
  res.status(201).json({
    data: await svc.createCustomerConversation(req.app, req.ctx, parsed.values),
  });
});

router.get('/conversations/:id/messages', async (req, res) => {
  const id = requireUuidParam(req.params.id);
  res.json({ data: await svc.listCustomerMessages(req.ctx, id) });
});

router.post('/conversations/:id/messages', async (req, res) => {
  const id = requireUuidParam(req.params.id);
  const parsed = parseBody({ message: t.string(4000, { required: true, min: 1 }) }, req.body);
  res.json({ data: await svc.sendCustomerMessage(req.app, req.ctx, id, parsed.values.message) });
});

router.post('/conversations/:id/request-human', async (req, res) => {
  const id = requireUuidParam(req.params.id);
  res.json({ data: await svc.requestHuman(req.ctx, id) });
});

module.exports = router;
