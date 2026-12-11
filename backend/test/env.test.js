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
