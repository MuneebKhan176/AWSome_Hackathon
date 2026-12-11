const express = require('express');
const { t, parseBody, parseQuery, requireUuidParam } = require('../backend/src/platform/http/validate');
const { listOwners, listConversations, startConversation, listMessages, assertCanAccessConversation, createMediaUpload, sendMessage, mediaView } = require('./service');

const router = express.Router();

router.get('/me', (req, res) => res.json({ data: { user_id: req.ctx.userId } }));

router.get('/owners', async (req, res) => {
  const { values } = parseQuery({ search: t.string(100) }, req.query);
  res.json({ data: await listOwners(req.ctx, values.search || '') });
});

router.get('/conversations', async (req, res) => {
  res.json({ data: await listConversations(req.ctx) });
});

router.post('/conversations', async (req, res) => {
  const { values } = parseBody({ business_id: t.uuid({ required: true }), owner_user_id: t.uuid({ required: true }) }, req.body);
  const result = await startConversation(req.ctx, values.business_id, values.owner_user_id);
  res.status(result.created ? 201 : 200).json({ data: result });
});

router.get('/conversations/:id/messages', async (req, res) => {
  const id = requireUuidParam(req.params.id);
  res.json({ data: await listMessages(req.ctx, id) });
});

router.post('/conversations/:id/messages', async (req, res) => {
  const id = requireUuidParam(req.params.id);
  const { values } = parseBody({
    body: t.string(5000, { nullable: true }),
    media_key: t.string(512, { nullable: true }),
    media_name: t.string(180, { nullable: true }),
    media_size: t.int(0, 25 * 1024 * 1024, { nullable: true }),
  }, req.body);
  res.status(201).json({ data: await sendMessage(req.app, req.ctx, id, values) });
});

router.post('/conversations/:id/media/presign', async (req, res) => {
  const id = requireUuidParam(req.params.id);
  // Confirm participant status before issuing a write URL.
  await assertCanAccessConversation(req.ctx, id);
  const { values } = parseBody({
    file_name: t.string(180, { required: true }),
    content_type: t.string(100, { required: true, transform: 'lower' }),
    file_size: t.int(1, 25 * 1024 * 1024, { required: true }),
  }, req.body);
  res.status(201).json({ data: await createMediaUpload(req.app, req.ctx, id, {
    fileName: values.file_name, contentType: values.content_type, fileSize: values.file_size,
  }) });
});

router.get('/conversations/:id/media', async (req, res) => {
  const id = requireUuidParam(req.params.id);
  const { values } = parseQuery({ key: t.string(512, { required: true }) }, req.query);
  res.json({ data: await mediaView(req.app, req.ctx, id, values.key) });
});

module.exports = router;
