const test = require('node:test');
const assert = require('node:assert');
const { t, parseBody, parsePaging } = require('../src/platform/http/validate');

const fields = {
  name: t.string(10, { required: true }),
  price: t.decimal(15, 4, { required: true }),
  code: t.string(5, { createOnly: true, transform: 'upper' }),
  active: t.bool(),
};

test('rejects unknown keys such as business_id', () => {
  assert.throws(() => parseBody(fields, { name: 'a', price: '1', business_id: 'x' }), /Unknown/);
});

test('money stays an exact string, never a float', () => {
  assert.equal(parseBody(fields, { name: 'a', price: '0.1000' }).values.price, '0.1000');
  assert.throws(() => parseBody(fields, { name: 'a', price: '1.23456' }), /decimal places/);
  assert.throws(() => parseBody(fields, { name: 'a', price: '-5' }), /negative/);
});

test('required on create, optional on PATCH; createOnly is rejected on PATCH', () => {
  assert.throws(() => parseBody(fields, { name: 'a' }), /price is required/);
  assert.deepEqual(parseBody(fields, { active: false }, { partial: true }).values, { active: false });
  assert.throws(() => parseBody(fields, { code: 'ab' }, { partial: true }), /read-only/);
  assert.throws(() => parseBody(fields, {}, { partial: true }), /Nothing to update/);
});

test('paging bounds', () => {
  assert.deepEqual(parsePaging({}), { limit: 50, offset: 0 });
  assert.throws(() => parsePaging({ limit: '500' }));
});
