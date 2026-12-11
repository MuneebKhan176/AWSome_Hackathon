const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const { PutObjectCommand, DeleteObjectCommand, S3Client } = require('@aws-sdk/client-s3');
const { t, parseBody, parseQuery, requireUuidParam } = require('../../platform/http/validate');
const { requireRole } = require('../../platform/tenancy');
const { badRequest, unsupportedMediaType, unprocessable, serviceUnavailable } = require('../../platform/http/errors');
const svc = require('./service');
const { MAX_POLICY_CHARS, isValidPdfBuffer } = require('./policy');

function requirePolicyManager(req, res, next) {
  requireRole('OWNER', 'MANAGER')(req, res, next);
}

function getS3(app) {
  const config = app.locals.config.s3;
  if (!config?.bucket) throw serviceUnavailable('Private S3 storage is not configured for policy PDF uploads');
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
  express.raw({ type: () => true, limit: '10mb' }),
  async (req, res) => {
    const contentType = String(req.get('content-type') || '')
      .split(';', 1)[0].trim().toLowerCase();
    if (!['application/pdf', 'application/octet-stream'].includes(contentType)) {
      throw unsupportedMediaType('Send the PDF bytes with Content-Type: application/pdf');
    }
    if (!isValidPdfBuffer(req.body)) {
      const isBuffer = Buffer.isBuffer(req.body);
      throw badRequest('Upload a valid PDF policy document', {
        content_type: contentType || null,
        body_type: isBuffer ? 'Buffer' : (req.body === undefined ? 'undefined' : typeof req.body),
        byte_length: isBuffer ? req.body.length : null,
        pdf_signature_hex: isBuffer && req.body.length
          ? req.body.subarray(0, 8).toString('hex')
          : null,
      });
    }

    const target = getS3(req.app);
    const agent = req.app.locals.config.supportAgent || {};
    if (!agent.url || !agent.internalToken) {
      throw serviceUnavailable('The policy document reader is not configured');
    }

    let parsed;
    try {
      parsed = await fetch(agent.url.replace(/\/+$/, '') + '/internal/parse-pdf', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + agent.internalToken,
        },
        body: JSON.stringify({ file_base64: req.body.toString('base64') }),
        signal: AbortSignal.timeout(25000),
      });
    } catch {
      throw serviceUnavailable('The policy document reader is temporarily unavailable. Please retry the upload.');
    }

    if (parsed.status === 422) {
      throw unprocessable('The uploaded PDF is invalid or contains no extractable text');
    }
    if (!parsed.ok) {
      throw serviceUnavailable('The policy document reader could not process this upload. Check the support-agent service and retry.');
    }

    let result;
    try {
      result = await parsed.json();
    } catch {
      throw serviceUnavailable('The policy document reader returned an invalid response');
    }

    const extracted = typeof result.text === 'string'
      ? result.text.replace(/\u0000/g, '').trim()
      : '';
    if (extracted.length < 20) {
      throw unprocessable('No readable policy text was found in this PDF. Upload a text-based PDF or paste the policy text.');
    }
    if (extracted.length > MAX_POLICY_CHARS) {
      throw unprocessable('Extracted policy exceeds the 5,000-character limit. Upload a shorter PDF or paste a shorter policy.');
    }

    const key = 'support-policies/' + req.ctx.businessId + '/' + crypto.randomUUID() + '.pdf';
    try {
      await target.client.send(new PutObjectCommand({
        Bucket: target.bucket,
        Key: key,
        Body: req.body,
        ContentType: 'application/pdf',
        ServerSideEncryption: 'AES256',
      }));
    } catch {
      throw serviceUnavailable('The policy PDF could not be stored. Check private S3 access and retry.');
    }

    try {
      const saved = await svc.storeBusinessPolicy(req.ctx, {
        bot_enabled: false,
        policy_text: extracted,
        source_type: 'PDF',
        document_name: String(req.get('x-policy-filename') || 'organization-policy.pdf')
          .replace(/[^\w .()-]/g, '').slice(0, 180),
        document_key: key,
      });
      res.status(201).json({ data: saved });
    } catch (error) {
      // Do not leave a private PDF object behind when the database transaction fails.
      await target.client.send(new DeleteObjectCommand({
        Bucket: target.bucket,
        Key: key,
      })).catch(() => {});
      throw error;
    }
  });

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
