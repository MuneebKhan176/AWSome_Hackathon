const test = require('node:test');
const assert = require('node:assert/strict');
const {
  MAX_POLICY_CHARS,
  chunkPolicy,
  isValidPdfBuffer,
  assertPolicyReadyForBot,
} = require('../src/modules/support/policy');
const { t, parseBody } = require('../src/platform/http/validate');

test('policy text accepts 5,000 characters and rejects 5,001', () => {
  assert.equal(MAX_POLICY_CHARS, 5000);
  assert.equal(chunkPolicy('x'.repeat(5000)).normalized.length, 5000);
  assert.throws(() => chunkPolicy('x'.repeat(5001)), /1 and 5,000 characters/);
  assert.throws(() => chunkPolicy('   '), /1 and 5,000 characters/);
});

test('policy normalization handles Windows newlines and trailing line whitespace', () => {
  const result = chunkPolicy('Returns are accepted.  \r\nExchanges need a receipt.  \r\n');
  assert.equal(result.normalized, 'Returns are accepted.\nExchanges need a receipt.');
  assert.equal(result.chunks.length, 1);
});

test('policy chunking remains bounded and carries overlap into the next chunk', () => {
  const source = 'a'.repeat(5000);
  const result = chunkPolicy(source);
  assert.ok(result.chunks.length > 1);
  assert.ok(result.chunks.every((chunk) => chunk.length <= 1200));
  assert.equal(result.chunks[0], source.slice(0, 1200));
  assert.equal(result.chunks[1].slice(0, 120), source.slice(1080, 1200));
  assert.ok(result.chunks.at(-1).endsWith(source.slice(-100)));
});

test('PDF validation requires a Buffer containing a PDF signature', () => {
  assert.equal(isValidPdfBuffer(Buffer.from('%PDF-1.7\n')), true);
  assert.equal(isValidPdfBuffer(Buffer.from('not a pdf document')), false);
  assert.equal(isValidPdfBuffer('%PDF-1.7'), false);
  assert.equal(isValidPdfBuffer(Buffer.from('%PDF')), false);
});

test('bot enablement requires a saved text/PDF policy and at least one indexed chunk', () => {
  assert.throws(() => assertPolicyReadyForBot(null, false), (error) => error.status === 409);
  assert.throws(() => assertPolicyReadyForBot({
    policy_source_type: 'NONE', policy_text: 'Some policy',
  }, true), (error) => error.status === 409);
  assert.throws(() => assertPolicyReadyForBot({
    policy_source_type: 'TEXT', policy_text: 'Saved policy',
  }, false), (error) => error.status === 409);
  assert.doesNotThrow(() => assertPolicyReadyForBot({
    policy_source_type: 'PDF', policy_text: 'Extracted saved policy',
  }, true));
});

test('support API body contract accepts a boolean and enforces the policy limit', () => {
  const toggle = parseBody({ enabled: t.bool({ required: true }) }, { enabled: false });
  assert.equal(toggle.values.enabled, false);
  assert.throws(() => parseBody({ enabled: t.bool({ required: true }) }, { enabled: 'false' }), /true or false/);

  const policy = parseBody({
    bot_enabled: t.bool({ required: true }),
    policy_text: t.string(MAX_POLICY_CHARS, { required: true, min: 1 }),
  }, { bot_enabled: false, policy_text: 'x'.repeat(MAX_POLICY_CHARS) });
  assert.equal(policy.values.policy_text.length, MAX_POLICY_CHARS);
  assert.throws(() => parseBody({
    bot_enabled: t.bool({ required: true }),
    policy_text: t.string(MAX_POLICY_CHARS, { required: true, min: 1 }),
  }, { bot_enabled: false, policy_text: 'x'.repeat(MAX_POLICY_CHARS + 1) }), /at most 5000 characters/);
});
