const test = require('node:test');
const assert = require('node:assert');
const { t, parseBody, parsePaging, parseQuery, parseIdempotencyKey } = require('../src/platform/http/validate');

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
  assert.equal(parseBody(fields, { name: 'a', price: '-0.00' }).values.price, '0.00');
  assert.throws(() => parseBody(fields, { name: 'a', price: '1.23456' }), /decimal places/);
  assert.throws(() => parseBody(fields, { name: 'a', price: '-5' }), /negative/);
  assert.throws(() => parseBody(fields, { name: 'a', price: '1e5' }), /decimal places/);
});

test('gtZero rejects zero on positive decimals', () => {
  const posFields = { qty: t.decimal(15, 3, { required: true, gtZero: true }) };
  assert.equal(parseBody(posFields, { qty: '0.500' }).values.qty, '0.500');
  assert.throws(() => parseBody(posFields, { qty: '0' }), /greater than zero/);
  assert.throws(() => parseBody(posFields, { qty: '0.000' }), /greater than zero/);
});

test('rejects null bytes in text fields', () => {
  assert.throws(() => parseBody(fields, { name: 'abc\u0000', price: '1' }), /invalid characters/);
});

test('required on create, optional on PATCH; createOnly is rejected on PATCH', () => {
  assert.throws(() => parseBody(fields, { name: 'a' }), /price is required/);
  assert.deepEqual(parseBody(fields, { active: false }, { partial: true }).values, { active: false });
  assert.throws(() => parseBody(fields, { code: 'ab' }, { partial: true }), /read-only/);
  assert.throws(() => parseBody(fields, {}, { partial: true }), /Nothing to update/);
});

test('validates arrays of structured items and rejects unknown item keys', () => {
  const orderSchema = {
    items: t.array({
      kind: 'object',
      fields: {
        product_id: t.uuid({ required: true }),
        quantity: t.decimal(15, 3, { required: true, gtZero: true }),
      },
    }, { required: true, minItems: 1, maxItems: 5 }),
  };
  assert.throws(() => parseBody(orderSchema, { items: [] }), /at least 1/);
  assert.throws(() => parseBody(orderSchema, {
    items: [{ product_id: '11111111-1111-4111-8111-111111111111', quantity: '1', price: '99' }],
  }), /Unknown/);
  const parsed = parseBody(orderSchema, {
    items: [{ product_id: '11111111-1111-4111-8111-111111111111', quantity: '2' }],
  });
  assert.equal(parsed.values.items.length, 1);
});

test('validates dates and timestamps strictly', () => {
  const tsSchema = {
    occurred_at: t.timestamptz({ preserveDateOnly: true }),
    website: t.url(200),
  };
  assert.equal(parseBody(tsSchema, { occurred_at: '2026-12-11' }).values.occurred_at, '2026-12-11');
  assert.equal(parseBody(tsSchema, { occurred_at: '2026-12-11T10:00:00Z' }).values.occurred_at, '2026-12-11T10:00:00.000Z');
  assert.throws(() => parseBody(tsSchema, { occurred_at: '2026-02-30' }), /valid date/);
  assert.throws(() => parseBody(tsSchema, { website: 'javascript:alert(1)' }), /http or https/);
});

test('paging bounds and parseQuery reject malformed parameters', () => {
  assert.deepEqual(parsePaging({}), { limit: 50, offset: 0 });
  assert.throws(() => parsePaging({ limit: '500' }));
  assert.throws(() => parsePaging({ limit: '10.5' }));
  assert.throws(() => parsePaging({ limit: ['10', '20'] }));
  assert.throws(() => parsePaging({ offset: '' }));

  const qSchema = {
    include_inactive: { kind: 'boolString' },
    q: t.string(100, { nullable: true }),
  };
  assert.deepEqual(parseQuery(qSchema, { include_inactive: 'true', q: ' rice ' }), {
    limit: 50,
    offset: 0,
    values: { include_inactive: true, q: 'rice' },
  });
  assert.throws(() => parseQuery(qSchema, { unknown_param: '1' }), /Unknown query parameter/);
  assert.throws(() => parseQuery(qSchema, { include_inactive: 'yes' }), /true or false/);
  assert.throws(() => parseQuery(qSchema, { q: ['a', 'b'] }), /single query value/);
});

test('parseIdempotencyKey validates required and safe ASCII format', () => {
  const fakeReq = (v) => ({ get: () => v });
  assert.equal(parseIdempotencyKey(fakeReq(undefined)), null);
  assert.throws(() => parseIdempotencyKey(fakeReq(undefined), { required: true }), /required/);
  assert.throws(() => parseIdempotencyKey(fakeReq('has spaces')), /visible ASCII/);
  assert.equal(parseIdempotencyKey(fakeReq('order-req-123')), 'order-req-123');
});
