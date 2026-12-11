const { randomUUID } = require('crypto');
const { AppError, badRequest, forbidden } = require('../http/errors');

const PURPOSE_CONFIG = {
  PRODUCT_IMAGE: {
    folder: 'products',
    mimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
    writeRoles: ['OWNER', 'MANAGER'],
  },
  BUSINESS_LOGO: {
    folder: 'logos',
    mimeTypes: ['image/jpeg', 'image/png'],
    writeRoles: ['OWNER'],
  },
  PAYMENT_PROOF: {
    folder: 'payment-proofs',
    mimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
    writeRoles: ['OWNER', 'MANAGER', 'CASHIER', 'CUSTOMER'],
  },
  EXPENSE_RECEIPT: {
    folder: 'receipts',
    mimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
    writeRoles: ['OWNER', 'MANAGER'],
  },
};

const EXT_BY_MIME = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

const VALID_FOLDERS = ['products', 'payment-proofs', 'receipts', 'logos'];

function serviceUnavailable(msg) {
  return new AppError(503, msg, 'SERVICE_UNAVAILABLE');
}

function getS3Deps(app) {
  if (app?.locals?.s3Override) return app.locals.s3Override;
  const { S3Client, PutObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');
  const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
  const cfg = app?.locals?.config?.s3;
  if (!cfg?.bucket) {
    throw serviceUnavailable('S3 storage is not configured. Set S3_BUCKET in backend/.env.');
  }
  if (!app.locals._s3Client) {
    app.locals._s3Client = new S3Client({
      region: cfg.region,
      ...(cfg.endpoint ? { endpoint: cfg.endpoint } : {}),
      forcePathStyle: cfg.forcePathStyle,
    });
  }
  return {
    client: app.locals._s3Client,
    PutObjectCommand,
    GetObjectCommand,
    getSignedUrl,
  };
}

function assertS3Configured(config) {
  if (!config?.s3?.bucket) {
    throw serviceUnavailable('S3 storage is not configured. Set S3_BUCKET in backend/.env.');
  }
}

function buildTenantKey(businessId, purpose, contentType) {
  const spec = PURPOSE_CONFIG[purpose];
  if (!spec) throw badRequest('Invalid upload purpose');
  const ext = EXT_BY_MIME[contentType];
  if (!ext || !spec.mimeTypes.includes(contentType)) {
    throw badRequest(`Unsupported file type ${contentType} for ${purpose}`);
  }
  const now = new Date();
  const ym = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  return `businesses/${businessId}/${spec.folder}/${ym}/${randomUUID()}.${ext}`;
}

function assertTenantKey(businessId, key, allowedFolders = VALID_FOLDERS) {
  if (typeof key !== 'string' || !key.trim()) {
    throw badRequest('S3 object key is required');
  }
  const clean = key.trim();
  if (clean.length > 512 || clean.includes('..') || clean.includes('\u0000')) {
    throw badRequest('Invalid S3 object key');
  }
  const folderPattern = allowedFolders.join('|');
  const re = new RegExp(`^businesses/${businessId}/(${folderPattern})/\\d{6}/[0-9a-f-]{36}\\.(jpg|png|webp|pdf)$`);
  const match = re.exec(clean);
  if (!match) {
    throw badRequest('S3 object key does not belong to this business or has an invalid path');
  }
  return { key: clean, folder: match[1] };
}

function assertKeyReadAccess(ctx, folder) {
  if (folder === 'receipts' && !['OWNER', 'MANAGER'].includes(ctx.role)) {
    throw forbidden('Only owners and managers can view expense receipts');
  }
}

function verifyMagicBytes(buffer, contentType) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) return false;
  switch (contentType) {
    case 'image/jpeg':
      return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    case 'image/png':
      return buffer.length >= 8
        && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47
        && buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a;
    case 'image/webp':
      return buffer.length >= 12
        && buffer.subarray(0, 4).toString('ascii') === 'RIFF'
        && buffer.subarray(8, 12).toString('ascii') === 'WEBP';
    case 'application/pdf':
      return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
    default:
      return false;
  }
}

async function createPresignedUpload(app, ctx, { purpose, contentType, fileSize }) {
  const cfg = app.locals.config;
  assertS3Configured(cfg);
  const spec = PURPOSE_CONFIG[purpose];
  if (!spec) throw badRequest('Invalid upload purpose');
  if (!spec.writeRoles.includes(ctx.role)) {
    throw forbidden(`Your role cannot upload ${purpose.toLowerCase().replaceAll('_', ' ')}`);
  }
  if (!spec.mimeTypes.includes(contentType)) {
    throw badRequest(`Allowed file types for ${purpose}: ${spec.mimeTypes.join(', ')}`);
  }
  if (fileSize < 1 || fileSize > cfg.s3.maxUploadBytes) {
    throw badRequest(`File size must be between 1 byte and ${Math.round(cfg.s3.maxUploadBytes / (1024 * 1024))} MB`);
  }

  const objectKey = buildTenantKey(ctx.businessId, purpose, contentType);
  const { client, PutObjectCommand, getSignedUrl } = getS3Deps(app);
  const cmd = new PutObjectCommand({
    Bucket: cfg.s3.bucket,
    Key: objectKey,
    ContentType: contentType,
  });
  const uploadUrl = await getSignedUrl(client, cmd, { expiresIn: cfg.s3.presignPutTtlSeconds });
  return {
    object_key: objectKey,
    upload_url: uploadUrl,
    expires_in_seconds: cfg.s3.presignPutTtlSeconds,
    required_headers: { 'Content-Type': contentType },
  };
}

async function uploadBufferToS3(app, ctx, { purpose, contentType, buffer }) {
  const cfg = app.locals.config;
  assertS3Configured(cfg);
  const spec = PURPOSE_CONFIG[purpose];
  if (!spec) throw badRequest('Invalid upload purpose');
  if (!spec.writeRoles.includes(ctx.role)) {
    throw forbidden(`Your role cannot upload ${purpose.toLowerCase().replaceAll('_', ' ')}`);
  }
  if (!spec.mimeTypes.includes(contentType)) {
    throw badRequest(`Allowed file types for ${purpose}: ${spec.mimeTypes.join(', ')}`);
  }
  if (!Buffer.isBuffer(buffer) || buffer.length < 1 || buffer.length > cfg.s3.maxUploadBytes) {
    throw badRequest(`File size must be between 1 byte and ${Math.round(cfg.s3.maxUploadBytes / (1024 * 1024))} MB`);
  }
  if (!verifyMagicBytes(buffer, contentType)) {
    throw badRequest('File contents do not match the declared Content-Type');
  }

  const objectKey = buildTenantKey(ctx.businessId, purpose, contentType);
  const { client, PutObjectCommand } = getS3Deps(app);
  await client.send(new PutObjectCommand({
    Bucket: cfg.s3.bucket,
    Key: objectKey,
    Body: buffer,
    ContentType: contentType,
  }));
  return { object_key: objectKey };
}

async function createPresignedView(app, ctx, rawKey) {
  const cfg = app.locals.config;
  assertS3Configured(cfg);
  const { key, folder } = assertTenantKey(ctx.businessId, rawKey);
  assertKeyReadAccess(ctx, folder);

  const { client, GetObjectCommand, getSignedUrl } = getS3Deps(app);
  const cmd = new GetObjectCommand({
    Bucket: cfg.s3.bucket,
    Key: key,
  });
  const viewUrl = await getSignedUrl(client, cmd, { expiresIn: cfg.s3.presignGetTtlSeconds });
  return {
    object_key: key,
    view_url: viewUrl,
    expires_in_seconds: cfg.s3.presignGetTtlSeconds,
  };
}

module.exports = {
  PURPOSE_CONFIG,
  assertTenantKey,
  verifyMagicBytes,
  createPresignedUpload,
  uploadBufferToS3,
  createPresignedView,
};
