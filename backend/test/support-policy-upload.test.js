const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('crypto');
const {
  buildPendingPolicyKey,
  assertPendingPolicyKey,
  sanitizePolicyFilename,
} = require('../src/modules/support/policy-upload');

test('pending PDF keys are generated inside the selected organization prefix', () => {
  const businessId = randomUUID();
  const key = buildPendingPolicyKey(businessId);
  const result = assertPendingPolicyKey(businessId, key);
  assert.equal(result.key, key);
  assert.equal(result.finalKey, key.replace('support-policies/pending/', 'support-policies/').replace('/' + businessId + '/', '/' + businessId + '/'));
});

test('pending PDF keys cannot cross organization boundaries', () => {
  const key = buildPendingPolicyKey(randomUUID());
  assert.throws(() => assertPendingPolicyKey(randomUUID(), key), /does not belong to this organization/);
});

test('pending PDF keys reject malformed paths and file extensions', () => {
  const businessId = randomUUID();
  assert.throws(() => assertPendingPolicyKey(businessId, '../support-policies/file.pdf'), /valid pending policy PDF/);
  assert.throws(() => assertPendingPolicyKey(businessId, 'support-policies/pending/' + businessId + '/' + randomUUID() + '.txt'), /does not belong to this organization/);
});

test('policy PDF names are sanitized and bounded', () => {
  assert.equal(sanitizePolicyFilename('../../my-policy<script>.pdf'), 'my-policyscript.pdf');
  assert.equal(sanitizePolicyFilename(''), 'organization-policy.pdf');
  assert.equal(sanitizePolicyFilename('a'.repeat(220)).length, 180);
});
