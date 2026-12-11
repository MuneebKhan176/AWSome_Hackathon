const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const { PutObjectCommand, GetObjectCommand, HeadObjectCommand, CopyObjectCommand, DeleteObjectCommand, S3Client } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { t, parseBody, parseQuery, requireUuidParam } = require('../../platform/http/validate');
const { requireRole } = require('../../platform/tenancy');
const { badRequest, unsupportedMediaType, unprocessable, serviceUnavailable } = require('../../platform/http/errors');
const svc = require('./service');
const { MAX_POLICY_CHARS, isValidPdfBuffer } = require('./policy');
const { buildPendingPolicyKey, assertPendingPolicyKey, sanitizePolicyFilename } = require('./policy-upload');

const MAX_POLICY_PDF_BYTES = 10 * 1024 * 1024;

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

async function extractPolicyText(req, target, pendingKey) {
  const agent = req.app.locals.config.supportAgent || {};
  if (!agent.url || !agent.internalToken) {
    throw serviceUnavailable('The policy document reader is not configured');
  }

  let fileUrl;
  try {
    fileUrl = await getSignedUrl(
      target.client,
      new GetObjectCommand({ Bucket: target.bucket, Key: pendingKey }),
      { expiresIn: 300 }
    );
  } catch {
    throw serviceUnavailable('The private policy PDF could not be opened for processing. Please retry.');
  }

  let parsed;
  try {
    parsed = await fetch(agent.url.replace(/\\/+$/, '') + '/internal/parse-pdf-url', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + agent.internalToken,
      },
      body: JSON.stringify({ file_url: fileUrl }),
      signal: AbortSignal.timeout(35000),
    });
  } catch {
    throw serviceUnavailable('The policy document reader is temporarily unavailable. Your upload is saved; retry processing.');
  }

  if (parsed.status === 413) {
    throw unprocessable('The policy PDF exceeds the 10 MB processing limit');
  }
  if (parsed.status === 422) {
    throw unprocessable('The uploaded PDF is invalid or contains no extractable text');
  }
  if (!parsed.ok) {
    throw serviceUnavailable('The policy document reader could not process this upload. Your upload is saved; retry processing.');
  }

  let result;
  try {
    result = await parsed.json();
  } catch {
    throw serviceUnavailable('The policy document reader returned an invalid response');
  }

  const extracted = typeof result.text === 'string'
    ? result.text.replace(/\\u0000/g, '').trim()
    : '';
  if (extracted.length < 20) {
    throw unprocessable('No readable policy text was found in this PDF. Upload a text-based PDF or paste the policy text.');
  }
  if (extracted.length > MAX_POLICY_CHARS) {
    throw unprocessable('Extracted policy exceeds the 5,000-character limit. Upload a shorter PDF or paste a shorter policy.');
  }
  return extracted;
}

async function savePolicyPdf(req, target, pendingKey, fileName, extracted) {
  const pending = assertPendingPolicyKey(req.ctx.businessId, pendingKey);
  const copySource = target.bucket + '/' + pendingKey.split('/').map(encodeURIComponent).join('/');
  try {
    await target.client.send(new CopyObjectCommand({
      Bucket: target.bucket,
      Key: pending.finalKey,
      CopySource: copySource,
      MetadataDirective: 'COPY',
      ServerSideEncryption: 'AES256',
    }));
  } catch {
    throw serviceUnavailable('The extracted policy PDF could not be finalized in private storage. Your upload is saved; retry processing.');
  }

  try {
    return await svc.storeBusinessPolicy(req.ctx, {
      bot_enabled: false,
      policy_text: extracted,
      source_type: 'PDF',
      document_name: sanitizePolicyFilename(fileName),
      document_key: pending.finalKey,
    });
  } catch (error) {
    await target.client.send(new DeleteObjectCommand({
      Bucket: target.bucket,
      Key: pending.finalKey,
    })).catch(() => {});
    throw error;
  }
}

async function completePolicyPdf(req, pendingKey, fileName, expectedSize) {
  const pending = assertPendingPolicyKey(req.ctx.businessId, pendingKey);
  const target = getS3(req.app);
  let head;
  try {
    head = await target.client.send(new HeadObjectCommand({
      Bucket: target.bucket,
      Key: pending.key,
    }));
  } catch (error) {
    if (error?.$metadata?.httpStatusCode === 404 || error?.name === 'NotFound' || error?.Code === 'NoSuchKey') {
      throw conflict('The PDF has not reached private storage yet. Retry the upload.');
    }
    throw serviceUnavailable('Could not verify the uploaded PDF in private storage. Please retry.');
  }

  if (!Number.isInteger(expectedSize) || expectedSize < 1 || expectedSize > MAX_POLICY_PDF_BYTES) {
    throw badRequest('Policy PDF must be between 1 byte and 10 MB');
  }
  if (Number(head.ContentLength) !== expectedSize) {
    throw conflict('The uploaded PDF size does not match the selected file. Please upload it again.');
  }
  if (String(head.ContentType || '').split(';', 1)[0].trim().toLowerCase() !== 'application/pdf') {
    throw unsupportedMediaType('The stored policy document is not a PDF');
  }

  const extracted = await extractPolicyText(req, target, pending.key);
  const saved = await savePolicyPdf(req, target, pending.key, fileName, extracted);
  return { saved, finalKey: pending.finalKey };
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

router.post('/policy-pdf/presign', requirePolicyManager, async (req, res) => {
  const parsed = parseBody({
    file_size: t.int(1, MAX_POLICY_PDF_BYTES, { required: true }),
    file_name: t.string(180, { required: true, min: 1 }),
  }, req.body);
  const target = getS3(req.app);
  const pendingKey = buildPendingPolicyKey(req.ctx.businessId);
  const expiresIn = req.app.locals.config.s3.presignPutTtlSeconds || 300;

  let uploadUrl;
  try {
    uploadUrl = await getSignedUrl(
      target.client,
      new PutObjectCommand({
        Bucket: target.bucket,
        Key: pendingKey,
        ContentType: 'application/pdf',
        ServerSideEncryption: 'AES256',
      }),
      { expiresIn }
    );
  } catch {
    throw serviceUnavailable('A private PDF upload URL could not be created. Check S3 signing permissions and retry.');
  }

  res.status(201).json({
    data: {
      object_key: pendingKey,
      upload_url: uploadUrl,
      expires_in_seconds: expiresIn,
      required_headers: {
        'Content-Type': 'application/pdf',
        'x-amz-server-side-encryption': 'AES256',
      },
    },
  });
});

router.post('/policy-pdf/complete', requirePolicyManager, async (req, res) => {
  const parsed = parseBody({
    object_key: t.string(512, { required: true }),
    file_name: t.string(180, { required: true, min: 1 }),
    file_size: t.int(1, MAX_POLICY_PDF_BYTES, { required: true }),
  }, req.body);
  const completed = await completePolicyPdf(
    req,
    parsed.values.object_key,
    parsed.values.file_name,
    parsed.values.file_size
  );
  res.status(201).json({ data: completed.saved });
});

// Same-origin binary fallback is retained for browsers that cannot PUT to S3 because
// bucket CORS is missing or blocked. It writes to the same tenant-scoped staging key.
router.post('/policy-pdf', requirePolicyManager,
  express.raw({ type: () => true, limit: '10mb' }),
  async (req, res) => {
    const contentType = String(req.get('content-type') || '')
      .split(';', 1)[0].trim().toLowerCase();
    if (!['application/pdf', 'application/octet-stream'].includes(contentType)) {
      throw unsupportedMediaType('Send the PDF bytes with Content-Type: application/pdf');
    }
    if (!isValidPdfBuffer(req.body) || req.body.length > MAX_POLICY_PDF_BYTES) {
      throw badRequest('Upload a valid PDF policy document smaller than or equal to 10 MB');
    }

    const target = getS3(req.app);
    const pendingKey = req.get('x-policy-object-key')
      ? assertPendingPolicyKey(req.ctx.businessId, req.get('x-policy-object-key')).key
      : buildPendingPolicyKey(req.ctx.businessId);
    try {
      await target.client.send(new PutObjectCommand({
        Bucket: target.bucket,
        Key: pendingKey,
        Body: req.body,
        ContentType: 'application/pdf',
        ServerSideEncryption: 'AES256',
      }));
    } catch {
      throw serviceUnavailable('The policy PDF could not be stored in private S3. Check the EC2 role permissions and retry.');
    }

    const completed = await completePolicyPdf(
      req,
      pendingKey,
      String(req.get('x-policy-filename') || 'organization-policy.pdf'),
      req.body.length
    );
    res.status(201).json({ data: completed.saved });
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
