const test = require('node:test');
const assert = require('node:assert');
const { loadConfig } = require('../src/config/env');

const base = { JWT_SECRET: 'x'.repeat(40), DB_HOST: 'db', DB_USER: 'db_master', DB_PASSWORD: 'p' };

test('accepts a minimal valid api config with defaults', () => {
  const c = loadConfig('api', base);
  assert.equal(c.port, 5000);
  assert.equal(c.serviceName, 'karobar-api');
  assert.equal(c.defaults.timezone, 'Asia/Karachi');
  assert.equal(c.defaults.currency, 'PKR');
  assert.equal(c.operations.idempotencyRequired, false);
  assert.equal(c.operations.idempotencyTtlHours, 24);
});

test('rejects missing required settings and lists every problem', () => {
  assert.throws(() => loadConfig('api', {}), (err) => {
    assert.ok(err.configErrors.some((e) => e.startsWith('JWT_SECRET')));
    assert.ok(err.configErrors.some((e) => e.startsWith('DB_HOST')));
    return true;
  });
});

test('worker does not need JWT_SECRET', () => {
  const { JWT_SECRET, ...rest } = base; // eslint-disable-line no-unused-vars
  assert.equal(loadConfig('worker', rest).serviceName, 'karobar-worker');
});

test('production accepts the configured master database identity and requires TLS', () => {
  assert.throws(() => loadConfig('api', { ...base, NODE_ENV: 'production', DB_SSL: 'false' }), /DB_SSL/);
});

test('production accepts the single master identity with password authentication', () => {
  const c = loadConfig('api', {
    ...base,
    NODE_ENV: 'production',
    DB_PASSWORD: 'master-password',
  });
  assert.equal(c.db.user, 'db_master');
});

test('validates DB pool bounds, currency, timezone, CORS origins, and Phase 03 operation flags', () => {
  assert.throws(() => loadConfig('api', { ...base, DB_POOL_MIN: '20', DB_POOL_MAX: '5' }), /DB_POOL_MIN/);
  assert.throws(() => loadConfig('api', { ...base, DEFAULT_CURRENCY: 'PK' }), /DEFAULT_CURRENCY/);
  assert.throws(() => loadConfig('api', { ...base, DEFAULT_BUSINESS_TIMEZONE: 'Mars/Olympus' }), /DEFAULT_BUSINESS_TIMEZONE/);
  assert.throws(() => loadConfig('api', { ...base, CORS_ALLOWED_ORIGINS: 'not-a-url' }), /CORS_ALLOWED_ORIGINS/);
  assert.throws(() => loadConfig('api', { ...base, ORDERS_IDEMPOTENCY_REQUIRED: 'yes' }), /ORDERS_IDEMPOTENCY_REQUIRED/);

  const c = loadConfig('api', {
    ...base,
    CORS_ALLOWED_ORIGINS: 'http://localhost:5173, https://app.example.com',
    ORDERS_IDEMPOTENCY_REQUIRED: 'true',
    IDEMPOTENCY_TTL_HOURS: '48',
    OPERATIONS_DEFAULT_BRANCH_REQUIRED: 'true',
  });
  assert.deepEqual(c.corsAllowedOrigins, ['http://localhost:5173', 'https://app.example.com']);
  assert.equal(c.operations.idempotencyRequired, true);
  assert.equal(c.operations.idempotencyTtlHours, 48);
  assert.equal(c.operations.defaultBranchRequired, true);
});

test('validates Phase 06 S3 storage environment configuration', () => {
  assert.throws(() => loadConfig('api', { ...base, S3_BUCKET: 'INVALID BUCKET!' }), /S3_BUCKET/);
  assert.throws(() => loadConfig('api', { ...base, S3_ENDPOINT: 'not-a-url' }), /S3_ENDPOINT/);
  assert.throws(() => loadConfig('api', { ...base, S3_MAX_UPLOAD_MB: '25' }), /S3_MAX_UPLOAD_MB/);
  assert.throws(() => loadConfig('api', { ...base, AWS_ACCESS_KEY_ID: 'only-key' }), /AWS_ACCESS_KEY_ID/);

  const c = loadConfig('api', {
    ...base,
    S3_BUCKET: 'karobar-media-prod',
    S3_REGION: 'ap-south-1',
    S3_ENDPOINT: 'http://localhost:9000',
    S3_FORCE_PATH_STYLE: 'true',
    S3_PRESIGN_PUT_TTL_SECONDS: '300',
    S3_PRESIGN_GET_TTL_SECONDS: '600',
    S3_MAX_UPLOAD_MB: '10',
    AWS_ACCESS_KEY_ID: 'minioadmin',
    AWS_SECRET_ACCESS_KEY: 'minioadmin',
  });
  assert.equal(c.s3.bucket, 'karobar-media-prod');
  assert.equal(c.s3.region, 'ap-south-1');
  assert.equal(c.s3.endpoint, 'http://localhost:9000');
  assert.equal(c.s3.forcePathStyle, true);
  assert.equal(c.s3.presignPutTtlSeconds, 300);
  assert.equal(c.s3.presignGetTtlSeconds, 600);
  assert.equal(c.s3.maxUploadBytes, 10 * 1024 * 1024);
  assert.equal(c.s3.hasStaticCredentials, true);
});
