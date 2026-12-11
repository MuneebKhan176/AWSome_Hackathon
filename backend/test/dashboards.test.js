// Phase 05 PostgreSQL integration tests: Spendings, Orders, and Earnings dashboards.
// Run with:
//   RUN_DB_TESTS=1 node --env-file=.env --test test/dashboards.test.js
const test = require('node:test');
const assert = require('node:assert');

const enabled = process.env.RUN_DB_TESTS === '1';

test('Phase 05 dashboards match stored business_transactions and products', { skip: !enabled && 'set RUN_DB_TESTS=1 with a migrated test database' }, async (t) => {
  const { randomUUID } = require('crypto');
  const jwt = require('jsonwebtoken');
  const { loadConfig } = require('../src/config/env');
  const { createApp } = require('../src/app');
  const { pool } = require('../src/platform/database');

  const config = loadConfig('api');
  const server = createApp(config).listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api`;
  t.after(async () => { server.close(); await pool.end(); });

  async function signup(label) {
    const email = `${label}-${randomUUID()}@test.local`;
    const { rows } = await pool.query(
      "INSERT INTO users (name, email, password_hash) VALUES ($1, $2, 'not-a-real-hash') RETURNING id",
      [`Test ${label}`, email]
    );
    return jwt.sign({ sub: rows[0].id }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' });
  }

  const call = async (token, method, path, body, businessId) => {
    const res = await fetch(base + path, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(businessId ? { 'X-Business-Id': businessId } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() };
  };

  const token = await signup('dash-owner');
  const biz = (await call(token, 'POST', '/businesses', { display_name: 'Dash Store' })).body.data;
  const units = (await call(token, 'GET', '/catalog/units', undefined, biz.id)).body.data;
  const pcs = units.find((u) => u.code === 'PCS');

  const withCost = (await call(token, 'POST', '/catalog/products', {
    sku: 'COST-1', name: 'Costed Item', unit_id: pcs.id, default_selling_price: '500', default_cost_price: '350', current_stock: '20',
  }, biz.id)).body.data;
  const noCost = (await call(token, 'POST', '/catalog/products', {
    sku: 'NOCOST-1', name: 'Uncosted Item', unit_id: pcs.id, default_selling_price: '200', current_stock: '20',
  }, biz.id)).body.data;

  // 2026-12-09T20:00:00Z is 2026-12-10 01:00:00 in Asia/Karachi (+05:00)
  await call(token, 'POST', '/orders', {
    items: [{ product_id: withCost.id, quantity: '2' }],
    occurred_at: '2026-12-09T20:00:00Z',
  }, biz.id);
  await call(token, 'POST', '/orders', {
    items: [{ product_id: noCost.id, quantity: '1' }],
    transaction_status: 'PENDING',
    occurred_at: '2026-12-10T10:00:00Z',
  }, biz.id);
  await call(token, 'POST', '/expenses', {
    category: 'RENT', description: 'Shop rent', amount: '400', occurred_at: '2026-12-10',
  }, biz.id);

  const spend = (await call(token, 'GET', '/dashboards/spendings?from=2026-12-10&to=2026-12-10', undefined, biz.id)).body.data;
  assert.equal(spend.kpis.total_spend.current, '400.0000');
  assert.equal(spend.by_category.length, 1);
  assert.equal(spend.by_category[0].category, 'RENT');

  const orders = (await call(token, 'GET', '/dashboards/orders?from=2026-12-10&to=2026-12-10', undefined, biz.id)).body.data;
  assert.equal(orders.kpis.order_count.current, 2);
  assert.equal(orders.kpis.order_value.current, '1200.0000');
  assert.equal(orders.status_chips.find((c) => c.status === 'COMPLETED').count, 1);
  assert.equal(orders.status_chips.find((c) => c.status === 'PENDING').count, 1);

  const earnings = (await call(token, 'GET', '/dashboards/earnings?from=2026-12-10&to=2026-12-10', undefined, biz.id)).body.data;
  assert.equal(earnings.kpis.revenue.current, '1000.0000');
  assert.equal(earnings.kpis.cost_total.current, '700.0000');
  assert.equal(earnings.kpis.gross_profit.current, '300.0000');
  assert.equal(earnings.kpis.expenses.current, '400.0000');
  assert.equal(earnings.kpis.estimated_operating_earnings.current, '-100.0000');
  assert.equal(earnings.estimate_notice.products_missing_cost_count, 1);
});
