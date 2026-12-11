const router = require('express').Router();
const express = require('express');
const crypto = require('crypto');
const { PutObjectCommand, S3Client } = require('@aws-sdk/client-s3');
const { t, parseBody, parseQuery, requireUuidParam } = require('../../platform/http/validate');
const { requireRole } = require('../../platform/tenancy');
const { badRequest } = require('../../platform/http/errors');
const svc = require('./service');

function requirePolicyManager(req, res, next) {
  requireRole('OWNER', 'MANAGER')(req, res, next);
}

function getS3(app) {
  const config = app.locals.config.s3;
  if (!config?.bucket) throw badRequest('Private S3 storage is not configured for policy PDF uploads');
  if (!app.locals._supportPolicyS3) {
    app.locals._supportPolicyS3 = new S3Client({
      region: config.region,
      ...(config.endpoint ? { endpoint: config.endpoint } : {}),
      forcePathStyle: config.forcePathStyle,
    });
  }
  return { client: app.locals._supportPolicyS3, bucket: config.bucket };
}

router.get('/settings', async (req, res) => {
  const policy = await svc.getBusinessPolicy(req.ctx);
  const { policy_document_key, ...safe } = policy;
  res.json({ data: safe });
});

router.put('/settings', requirePolicyManager, async (req, res) => {
  const parsed = parseBody({
    bot_enabled: t.bool({ required: true }),
    policy_text: t.string(5000, { required: true, min: 1 }),
  }, req.body);
  res.json({
    data: await svc.storeBusinessPolicy(req.ctx, {
      bot_enabled: parsed.values.bot_enabled,
      policy_text: parsed.values.policy_text,
      source_type: 'TEXT',
      document_name: null,
      document_key: null,
    }),
  });
});

router.post('/policy-pdf', requirePolicyManager,
  express.raw({ type: 'application/pdf', limit: '10mb' }),
  async (req, res) => {
    if (!Buffer.isBuffer(req.body) || req.body.length < 8 || req.body.subarray(0, 5).toString() !== '%PDF-') {
      throw badRequest('Upload a valid PDF policy document');
    }
    const agent = req.app.locals.config.supportAgent || {};
    if (!agent.url || !agent.internalToken) throw badRequest('The document reader service is not configured');
    const encoded = req.body.toString('base64');
    const parsed = await fetch(agent.url.replace(/\/+$/, '') + '/internal/parse-pdf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + agent.internalToken },
      body: JSON.stringify({ file_base64: encoded }),
      signal: AbortSignal.timeout(25000),
    });
    if (!parsed.ok) throw badRequest('The policy PDF could not be read. Try a text-based PDF or paste the policy text.');
    const result = await parsed.json();
    const extracted = String(result.text || '').trim();
    if (extracted.length < 20) throw badRequest('No readable policy text was found in this PDF. Upload a text-based PDF or paste the policy text.');
    if (extracted.length > 5000) throw badRequest('Extracted policy exceeds the 5,000-character limit. Upload a shorter PDF or paste a shorter policy.');

    const config = req.app.locals.config.s3;
    const target = getS3(req.app);
    const key = 'support-policies/' + req.ctx.businessId + '/' + crypto.randomUUID() + '.pdf';
    await target.client.send(new PutObjectCommand({
      Bucket: target.bucket, Key: key, Body: req.body,
      ContentType: 'application/pdf', ServerSideEncryption: 'AES256',
    }));
    const saved = await svc.storeBusinessPolicy(req.ctx, {
      bot_enabled: false,
      policy_text: extracted,
      source_type: 'PDF',
      document_name: String(req.get('x-policy-filename') || 'organization-policy.pdf').replace(/[^\w .()-]/g, '').slice(0, 180),
      document_key: key,
    });
    res.status(201).json({ data: saved });
  }
);

router.patch('/bot', requirePolicyManager, async (req, res) => {
  const parsed = parseBody({ enabled: t.bool({ required: true }) }, req.body);
  res.json({ data: await svc.setBotEnabled(req.ctx, parsed.values.enabled) });
});

router.get('/conversations', async (req, res) => {
  const parsed = parseQuery({ status: t.enumOf(['WAITING_HUMAN', 'IN_PROGRESS', 'AI_HANDLED', 'RESOLVED', 'CLOSED']) }, req.query);
  res.json({ data: await svc.listBusinessConversations(req.ctx, parsed.values.status || '') });
});

router.get('/conversations/:id/messages', async (req, res) => {
  const id = requireUuidParam(req.params.id);
  res.json({ data: await svc.listBusinessMessages(req.ctx, id) });
});

router.post('/conversations/:id/messages', async (req, res) => {
  const id = requireUuidParam(req.params.id);
  const parsed = parseBody({ message: t.string(4000, { required: true, min: 1 }) }, req.body);
  res.status(201).json({ data: await svc.sendBusinessMessage(req.ctx, id, parsed.values.message) });
});

router.post('/conversations/:id/resolve', async (req, res) => {
  const id = requireUuidParam(req.params.id);
  res.json({ data: await svc.resolveBusinessConversation(req.ctx, id) });
});

module.exports = router;
