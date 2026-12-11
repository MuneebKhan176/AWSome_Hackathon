const test = require('node:test');
const assert = require('node:assert');
const { loadConfig } = require('../src/config/env');

const base = { JWT_SECRET: 'x'.repeat(40), DB_HOST: 'db', DB_USER: 'karobar_app', DB_PASSWORD: 'p' };

test('accepts a minimal valid api config with defaults', () => {
  const c = loadConfig('api', base);
  assert.equal(c.port, 5000);
  assert.equal(c.serviceName, 'karobar-api');
  assert.equal(c.defaults.timezone, 'Asia/Karachi');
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

test('IAM auth requires AWS_REGION; production rejects master identity and plain TCP', () => {
  assert.throws(() => loadConfig('api', { ...base, DB_PASSWORD: '' }), /AWS_REGION/);
  assert.throws(() => loadConfig('api', { ...base, NODE_ENV: 'production', DB_USER: 'postgres' }), /master identity/);
  assert.throws(() => loadConfig('api', { ...base, NODE_ENV: 'production', DB_SSL: 'false' }), /DB_SSL/);
});

test('production accepts the runtime role with IAM authentication', () => {
  const c = loadConfig('api', {
    ...base,
    NODE_ENV: 'production',
    DB_PASSWORD: '',
    AWS_REGION: 'ap-southeast-2',
  });
  assert.equal(c.db.user, 'karobar_app');
  assert.equal(c.db.usesIamAuth, true);
});
