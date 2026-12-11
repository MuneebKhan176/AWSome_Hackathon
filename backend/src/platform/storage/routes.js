const express = require('express');
const { t, parseBody, parseQuery } = require('../http/validate');
const { badRequest } = require('../http/errors');
const { requireRole, ROLES } = require('../tenancy');
const {
  PURPOSE_CONFIG,
  createPresignedUpload,
  uploadBufferToS3,
  createPresignedView,
} = require('./s3');

const router = express.Router();

const ALL_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

const presignUploadFields = {
  purpose: t.enumOf(Object.keys(PURPOSE_CONFIG), { required: true }),
  content_type: t.string(100, { required: true, transform: 'lower' }),
  file_size: t.int(1, 10 * 1024 * 1024, { required: true }),
  file_name: t.string(200, { nullable: true }),
};

const presignViewQuery = {
  key: t.string(512, { required: true }),
};

const batchPresignFields = {
  keys: t.array(t.string(512), { required: true, minItems: 1, maxItems: 100 }),
};

router.post('/presign-upload', requireRole(...ROLES), async (req, res) => {
  const { values } = parseBody(presignUploadFields, req.body);
  const result = await createPresignedUpload(req.app, req.ctx, {
    purpose: values.purpose,
    contentType: values.content_type,
    fileSize: values.file_size,
  });
  res.status(201).json({ data: result });
});

// Direct binary fallback when browser cannot PUT directly to S3 (e.g. strict CORS or proxy).
router.post(
  '/upload',
  requireRole(...ROLES),
  express.raw({ type: ALL_MIME_TYPES, limit: '11mb' }),
  async (req, res) => {
    const rawPurpose = req.get('x-upload-purpose') || req.query.purpose;
    if (typeof rawPurpose !== 'string' || !rawPurpose.trim()) {
      throw badRequest('purpose is required (X-Upload-Purpose header or purpose query param)');
    }
    const purpose = rawPurpose.trim().toUpperCase();
    const contentType = (req.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      throw badRequest('Binary file body is required with Content-Type image/jpeg, image/png, image/webp, or application/pdf');
    }
    const result = await uploadBufferToS3(req.app, req.ctx, {
      purpose,
      contentType,
      buffer: req.body,
    });
    res.status(201).json({ data: result });
  }
);

router.get('/presign-view', requireRole(...ROLES), async (req, res) => {
  const { values } = parseQuery(presignViewQuery, req.query);
  if (!values.key) throw badRequest('key is required');
  const result = await createPresignedView(req.app, req.ctx, values.key);
  res.json({ data: result });
});

router.post('/presign-views', requireRole(...ROLES), async (req, res) => {
  const { values } = parseBody(batchPresignFields, req.body);
  const uniqueKeys = [...new Set(values.keys)];
  const entries = await Promise.all(
    uniqueKeys.map(async (k) => {
      const view = await createPresignedView(req.app, req.ctx, k);
      return [k, view.view_url];
    })
  );
  res.json({
    data: {
      urls: Object.fromEntries(entries),
      expires_in_seconds: req.app.locals.config.s3.presignGetTtlSeconds,
    },
  });
});

module.exports = router;
