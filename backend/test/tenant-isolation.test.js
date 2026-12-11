// Phase 02 exit criterion: tenant A cannot read/write tenant B through the API or via RLS.
// Needs a migrated database and the RUNTIME role (karobar_app), never the owner/master:
//   RUN_DB_TESTS=1 node --env-file=.env.test --test test/tenant-isolation.test.js
const test = require('node:test');
const assert = require('node:assert');

const enabled = process.env.RUN_DB_TESTS === '1';

test('tenant isolation (API + RLS)', { skip: !enabled && 'set RUN_DB_TESTS=1 with a migrated test database' }, async (t) => {
  const { randomUUID } = require('crypto');
  const jwt = require('jsonwebtoken');
  const { loadConfig } = require('../src/config/env');
  const { createApp } = require('../src/app');
  const { pool, withTenant } = require('../src/platform/database');

  const config = loadConfig('api');
  const server = createApp(config).listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api`;
  t.after(async () => { server.close(); await pool.end(); });

  const emails = {};
  async function signup(label) {
    emails[label] = `${label}-${randomUUID()}@test.local`;
    const { rows } = await pool.query(
      "INSERT INTO users (name, email, password_hash) VALUES ($1, $2, 'not-a-real-hash') RETURNING id",
      [`Test ${label}`, emails[label]]
    );
    return jwt.sign({ sub: rows[0].id }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' });
  }
  const call = async (token, method, path, body, businessId) => {
    const res = await fetch(base + path, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(businessId && { 'X-Business-Id': businessId }) },
      body: body && JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };

  const tokenA = await signup('a');
  const tokenB = await signup('b');
  const bizA = (await call(tokenA, 'POST', '/businesses', { display_name: 'Tenant A Store' })).body.data;
  const bizB = (await call(tokenB, 'POST', '/businesses', { display_name: 'Tenant B Store' })).body.data;
  assert.ok(bizA.id && bizB.id);

  const unitsA = (await call(tokenA, 'GET', '/catalog/units', null, bizA.id)).body.data;
  const unitsB = (await call(tokenB, 'GET', '/catalog/units', null, bizB.id)).body.data;
  const pcsA = unitsA.find((u) => u.code === 'PCS');
  const productA = (await call(tokenA, 'POST', '/catalog/products',
    { sku: 'a-1', name: 'A secret product', unit_id: pcsA.id, default_selling_price: '100' }, bizA.id)).body.data;
  assert.equal(productA.default_selling_price, '100.0000');

  await t.test('B cannot select business A by header', async () => {
    const r = await call(tokenB, 'GET', '/catalog/products', null, bizA.id);
    assert.equal(r.status, 403);
  });

  await t.test('B cannot read or update A product inside B context', async () => {
    assert.equal((await call(tokenB, 'GET', `/catalog/products/${productA.id}`, null, bizB.id)).status, 404);
    assert.equal((await call(tokenB, 'PATCH', `/catalog/products/${productA.id}`, { name: 'hijack' }, bizB.id)).status, 404);
  });

  await t.test('B cannot reference A unit (composite FK)', async () => {
    const r = await call(tokenB, 'POST', '/catalog/products', { sku: 'b-1', name: 'B', unit_id: pcsA.id, default_selling_price: '1' }, bizB.id);
    assert.equal(r.status, 400);
  });

  await t.test('B cannot write business_id through the body', async () => {
    const r = await call(tokenB, 'POST', '/parties/customers', { display_name: 'x', business_id: bizA.id }, bizB.id);
    assert.equal(r.status, 400);
  });

  await t.test('RLS hides A rows and blocks cross-tenant inserts even if a query forgets the filter', async () => {
    const userB = (await pool.query('SELECT user_id FROM business_memberships WHERE business_id = $1', [bizB.id])).rows;
    assert.equal(userB.length, 0, 'without tenant context the runtime role sees no memberships');
    await withTenant({ businessId: bizB.id }, async (c) => {
      const rows = (await c.query('SELECT business_id FROM products')).rows; // no WHERE on purpose
      assert.ok(rows.every((r) => r.business_id === bizB.id));
      await assert.rejects(
        c.query("INSERT INTO customers (business_id, display_name) VALUES ($1, 'x')", [bizA.id]),
        /row-level security/
      );
    });
  });

  await t.test('price change writes append-only history', async () => {
    await call(tokenA, 'PATCH', `/catalog/products/${productA.id}`, { default_selling_price: '120', price_change_reason: 'supplier increase' }, bizA.id);
    const h = (await call(tokenA, 'GET', `/catalog/products/${productA.id}/price-history`, null, bizA.id)).body.data;
    assert.equal(h.length, 1);
    assert.equal(h[0].old_selling_price, '100.0000');
    assert.equal(h[0].new_selling_price, '120.0000');
  });

  await t.test('cashier can add customers but not products; owner cannot remove themselves', async () => {
    assert.ok(unitsB.length > 0);
    const tokenC = await signup('c');
    const added = await call(tokenA, 'POST', '/business/members', { email: emails.c, role_code: 'CASHIER' }, bizA.id);
    assert.equal(added.status, 201);
    assert.equal((await call(tokenC, 'POST', '/catalog/products',
      { sku: 'c-1', name: 'C', unit_id: pcsA.id, default_selling_price: '1' }, bizA.id)).status, 403);
    assert.equal((await call(tokenC, 'POST', '/parties/customers', { display_name: 'Walk-in' }, bizA.id)).status, 201);
    assert.equal((await call(tokenC, 'GET', '/business/members', null, bizA.id)).status, 403);

    const members = (await call(tokenA, 'GET', '/business/members', null, bizA.id)).body.data;
    const owner = members.find((m) => m.role_code === 'OWNER');
    assert.equal((await call(tokenA, 'PATCH', `/business/members/${owner.id}`, { status: 'REMOVED' }, bizA.id)).status, 400);
  });

  await t.test('every write left an audit row', async () => {
    const r = await call(tokenA, 'GET', '/audit-logs', null, bizA.id);
    const actions = r.body.data.map((a) => a.action_key);
    for (const a of ['business.created', 'product.created', 'product.updated', 'membership.created', 'customer.created']) {
      assert.ok(actions.includes(a), `missing ${a}`);
    }
  });
});
