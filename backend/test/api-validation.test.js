// In-process Express API validation & route tests (stubs Database/db pool so it runs without PostgreSQL).
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { PassThrough } = require('node:stream');
const path = require('path');
const { randomUUID } = require('crypto');
const jwt = require('jsonwebtoken');

function invokeApp(app, { method, url, headers = {}, body }) {
  return new Promise((resolve, reject) => {
    const payload = body !== undefined ? Buffer.from(JSON.stringify(body), 'utf8') : null;
    const reqHeaders = {};
    for (const [k, v] of Object.entries(headers)) reqHeaders[k.toLowerCase()] = String(v);
    if (payload) {
      reqHeaders['content-type'] = 'application/json';
      reqHeaders['content-length'] = String(payload.length);
    }

    const reqSocket = new PassThrough();
    reqSocket.remoteAddress = '127.0.0.1';
    reqSocket.encrypted = false;
    const req = new PassThrough();
    req.method = method;
    req.url = url;
    req.headers = reqHeaders;
    req.httpVersion = '1.1';
    req.httpVersionMajor = 1;
    req.httpVersionMinor = 1;
    req.socket = reqSocket;
    req.connection = reqSocket;
    req.get = (name) => reqHeaders[name.toLowerCase()];
    if (payload) req.end(payload);
    else req.end();

    const chunks = [];
    const resHeaders = {};
    const outSocket = new PassThrough();
    outSocket.cork = () => {};
    outSocket.uncork = () => {};
    outSocket.on('data', (c) => chunks.push(c));

    const res = new http.ServerResponse(req);
    res.assignSocket(outSocket);
    const origSetHeader = res.setHeader.bind(res);
    res.setHeader = (k, v) => {
      resHeaders[k.toLowerCase()] = v;
      return origSetHeader(k, v);
    };
    res.on('finish', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      const idx = raw.indexOf('\r\n\r\n');
      const bodyStr = idx >= 0 ? raw.slice(idx + 4) : raw;
      let parsed = {};
      try { parsed = bodyStr ? JSON.parse(bodyStr) : {}; } catch { parsed = { raw: bodyStr }; }
      resolve({
        status: res.statusCode,
        headers: { get: (k) => resHeaders[k.toLowerCase()] ?? res.getHeader(k) ?? null },
        body: parsed,
      });
    });
    res.on('error', reject);
    app(req, res, reject);
  });
}

test('API validation and Phase 01-03 route contracts (mocked DB)', async (t) => {
  const dbPath = path.resolve(__dirname, '../../Database/db.js');
  const prevDbCache = require.cache[dbPath];

  const bizId = randomUUID();
  const branch1Id = randomUUID();
  const branch2Id = randomUUID();
  const ownerAppUserId = randomUUID();
  const cashierAppUserId = randomUUID();
  const prodId = randomUUID();
  const orderId = randomUUID();
  const expenseId = randomUUID();

  let currentActorSub = 'sub-owner';
  let currentRole = 'OWNER';
  let currentBranch = null;
  let productStock = '10.000';
  let allowNegativeStock = false;
  const insertedTx = new Map();

  const mockClient = {
    async query(sql, params = []) {
      const s = sql.replace(/\s+/g, ' ').trim();
      const usedPlaceholders = new Set();
      for (const m of s.matchAll(/\$(\d+)/g)) usedPlaceholders.add(Number(m[1]));
      for (let i = 1; i <= params.length; i += 1) {
        if (!usedPlaceholders.has(i)) {
          throw new Error(`SQL bind mismatch: parameter $${i} is unused in query: ${s.slice(0, 120)}`);
        }
      }
      for (const idx of usedPlaceholders) {
        if (idx < 1 || idx > params.length) {
          throw new Error(`SQL bind mismatch: placeholder $${idx} exceeds params.length (${params.length})`);
        }
      }
      if (s === 'BEGIN' || s === 'COMMIT' || s === 'ROLLBACK' || s.startsWith('SELECT set_config')) {
        return { rows: [] };
      }
      if (s.startsWith('SAVEPOINT') || s.startsWith('RELEASE SAVEPOINT') || s.startsWith('ROLLBACK TO SAVEPOINT')) {
        return { rows: [] };
      }
      if (s.includes('FROM business_memberships m JOIN businesses b')) {
        if (params[0] !== bizId) return { rows: [] };
        return {
          rows: [{
            id: randomUUID(),
            role_code: currentRole,
            branch_id: currentBranch,
            business_status: 'ACTIVE',
            timezone: 'Asia/Karachi',
            default_currency: 'PKR',
          }],
        };
      }
      if (s.startsWith('INSERT INTO audit_logs')) return { rows: [] };
      if (s.startsWith('SELECT * FROM business_transactions WHERE business_id = $1 AND idempotency_key = $2')) {
        for (const row of insertedTx.values()) {
          if (row.business_id === params[0] && row.idempotency_key === params[1]) return { rows: [row] };
        }
        return { rows: [] };
      }
      if (s.startsWith('SELECT id, status FROM business_branches')) {
        if (params[1] === branch1Id || params[1] === branch2Id) {
          return { rows: [{ id: params[1], status: 'ACTIVE' }] };
        }
        return { rows: [] };
      }
      if (s.includes('FROM business_branches WHERE business_id = $1 AND is_primary = true')) {
        return { rows: [{ id: branch1Id }] };
      }
      if (s.includes('FROM products p JOIN units_of_measure u')) {
        const isSingle = s.includes('p.id = $2');
        if (isSingle && params[1] !== prodId) return { rows: [] };
        return {
          rows: [{
            id: prodId,
            sku: 'RICE-1',
            name: 'Basmati Rice',
            is_active: true,
            track_inventory: true,
            current_stock: productStock,
            default_selling_price: '320.0000',
            default_cost_price: '280.0000',
            unit_code: 'PCS',
            decimal_places: 0,
          }],
        };
      }
      if (s.startsWith('SELECT id, current_stock FROM products')) {
        return { rows: [{ id: prodId, current_stock: productStock }] };
      }
      if (s.startsWith('UPDATE products SET current_stock = $3')) {
        productStock = params[2];
        return {
          rows: [{
            id: prodId,
            business_id: bizId,
            sku: 'RICE-1',
            name: 'Basmati Rice',
            track_inventory: true,
            current_stock: productStock,
          }],
        };
      }
      if (s.startsWith('SELECT allow_negative_stock FROM business_settings')) {
        return { rows: [{ allow_negative_stock: allowNegativeStock }] };
      }
      if (s.startsWith('SELECT * FROM business_transactions WHERE business_id = $1 AND id = $2')) {
        const row = insertedTx.get(params[1]);
        return { rows: row ? [row] : [] };
      }
      if (s.startsWith("UPDATE business_transactions SET transaction_status = 'CANCELLED'")) {
        const row = insertedTx.get(params[1]);
        const updated = {
          ...row,
          transaction_status: 'CANCELLED',
          payment_status: params[2],
          stock_restored: true,
          cancelled_at: new Date().toISOString(),
          cancelled_by: params[3],
          cancellation_reason: params[4],
        };
        insertedTx.set(row.id, updated);
        return { rows: [updated] };
      }
      if (s.startsWith('INSERT INTO business_transactions')) {
        const isSale = s.includes("'SALE'");
        const row = isSale ? {
          id: orderId,
          business_id: params[0],
          branch_id: params[1],
          type: 'SALE',
          reference_no: params[2],
          customer_id: params[3],
          customer_name: params[4],
          customer_email: params[5],
          customer_phone: params[6],
          items: JSON.parse(params[7]),
          category: null,
          description: params[8],
          subtotal: params[9],
          discount: params[10],
          amount: params[11],
          cost_total: params[12],
          has_incomplete_cost: params[13],
          payment_method: params[14],
          payment_status: params[15],
          transaction_status: params[16],
          email_status: JSON.parse(params[17]),
          idempotency_key: params[18],
          request_hash: params[19],
          public_tracking_token: params[20],
        } : {
          id: expenseId,
          business_id: params[0],
          branch_id: params[1],
          type: 'EXPENSE',
          reference_no: params[2],
          items: [],
          category: params[3],
          description: params[4],
          subtotal: '0.0000',
          discount: '0.0000',
          amount: params[5],
          cost_total: '0.0000',
          has_incomplete_cost: false,
          payment_method: params[6],
          payment_status: params[7],
          transaction_status: 'RECORDED',
          idempotency_key: params[8],
          request_hash: params[9],
          receipt_s3_key: params[10],
        };
        insertedTx.set(row.id, row);
        return { rows: [row] };
      }
      if (s.startsWith('SELECT id FROM business_branches WHERE business_id = $1 AND id = $2')) {
        return { rows: (params[1] === branch1Id || params[1] === branch2Id) ? [{ id: params[1] }] : [] };
      }
      if (s.startsWith('WITH days AS ( SELECT generate_series')) {
        if (s.includes('AS expenses,')) {
          return {
            rows: [{
              date: '2026-12-10',
              revenue: '1000.0000',
              cost_total: '600.0000',
              expenses: '250.0000',
              sale_count: 2,
              expense_count: 1,
              has_incomplete_cost: true,
            }],
          };
        }
        if (s.includes('AS order_count')) {
          return { rows: [{ date: '2026-12-10', order_count: 2, order_value: '1000.0000' }] };
        }
        return { rows: [{ date: '2026-12-10', amount: '250.0000', count: 1 }] };
      }
      if (s.includes('GROUP BY t.category')) {
        return { rows: [{ category: 'RENT', amount: '250.0000', count: 1 }] };
      }
      if (s.includes('GROUP BY t.transaction_status')) {
        return { rows: [{ status: 'COMPLETED', count: 2, amount: '1000.0000' }] };
      }
      if (s.includes('AS current_spend')) {
        return {
          rows: [{
            current_spend: '250.0000',
            current_count: 1,
            unpaid_spend: '50.0000',
            prev_spend: '200.0000',
            prev_count: 1,
          }],
        };
      }
      if (s.includes('AS current_orders')) {
        return {
          rows: [{
            current_orders: 2,
            current_value: '1000.0000',
            paid_value: '1000.0000',
            unpaid_value: '0.0000',
            prev_orders: 1,
            prev_value: '500.0000',
          }],
        };
      }
      if (s.includes('AS curr_revenue')) {
        return {
          rows: [{
            curr_revenue: '1000.0000',
            curr_cost: '600.0000',
            curr_incomplete_orders: 1,
            curr_incomplete_revenue: '400.0000',
            prev_revenue: '800.0000',
            prev_cost: '500.0000',
            curr_expenses: '250.0000',
            prev_expenses: '200.0000',
          }],
        };
      }
      if (s.includes('AS missing_cost_products')) {
        return { rows: [{ missing_cost_products: 1, active_products: 3 }] };
      }
      if (s.startsWith('SELECT * FROM business_settings WHERE business_id = $1 FOR UPDATE')) {
        return { rows: [{ id: randomUUID(), business_id: bizId, preferences: {} }] };
      }
      if (s.startsWith('UPDATE business_settings SET')) {
        return { rows: [{ id: randomUUID(), business_id: bizId, preferences: JSON.parse(params[1]) }] };
      }
      return { rows: [] };
    },
    release() {},
  };

  const mockPool = {
    async connect() { return mockClient; },
    async query(sql, params = []) {
      const s = sql.replace(/\s+/g, ' ').trim();
      if (s === 'SELECT 1') return { rows: [{ '?column?': 1 }] };
      if (s.startsWith('SELECT id, full_name, email, status FROM app_users WHERE auth_subject')) {
        const isOwner = params[0] === 'sub-owner';
        return {
          rows: [{
            id: isOwner ? ownerAppUserId : cashierAppUserId,
            full_name: isOwner ? 'Owner User' : 'Cashier User',
            email: isOwner ? 'owner@test.local' : 'cashier@test.local',
            status: 'ACTIVE',
          }],
        };
      }
      return { rows: [] };
    },
    async end() {},
  };

  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: mockPool };

  const { loadConfig } = require('../src/config/env');
  const { createApp } = require('../src/app');

  const secret = 'y'.repeat(40);
  const prevJwtSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = secret;
  const config = loadConfig('api', {
    NODE_ENV: 'test',
    JWT_SECRET: secret,
    DB_HOST: 'localhost',
    DB_USER: 'master',
    DB_PASSWORD: 'secret',
    DB_SSL: 'false',
  });
  const app = createApp(config);

  t.after(() => {
    if (prevJwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevJwtSecret;
    if (prevDbCache) require.cache[dbPath] = prevDbCache;
    else delete require.cache[dbPath];
  });

  const sign = (sub) => jwt.sign({ sub }, secret, { algorithm: 'HS256', expiresIn: '5m' });
  const call = (token, method, urlPath, body, extraHeaders = {}) => invokeApp(app, {
    method,
    url: `/api${urlPath}`,
    headers: {
      Authorization: `Bearer ${token}`,
      'X-Business-Id': bizId,
      ...extraHeaders,
    },
    body,
  });

  const ownerToken = sign('sub-owner');
  const cashierToken = sign('sub-cashier');

  await t.test('rejects unknown query params and invalid include_inactive on Phase 02 routes', async () => {
    currentActorSub = 'sub-owner';
    currentRole = 'OWNER';
    currentBranch = null;

    const r1 = await call(ownerToken, 'GET', '/catalog/products?include_inactive=nope');
    assert.equal(r1.status, 400);
    const r2 = await call(ownerToken, 'GET', '/catalog/products?bogus=1');
    assert.equal(r2.status, 400);
    const r3 = await call(ownerToken, 'GET', '/audit-logs?entity_type=Bad!Type');
    assert.equal(r3.status, 400);
    const r4 = await call(ownerToken, 'POST', '/parties/customers', { display_name: 'X', phone: '-----' });
    assert.equal(r4.status, 400);
  });

  await t.test('validates business_settings.preferences public profile metadata', async () => {
    currentActorSub = 'sub-owner';
    currentRole = 'OWNER';
    currentBranch = null;

    const bad = await call(ownerToken, 'PATCH', '/business/settings', {
      preferences: { public_profile_enabled: 'yes', public_website: 'ftp://bad' },
    });
    assert.equal(bad.status, 400);

    const ok = await call(ownerToken, 'PATCH', '/business/settings', {
      preferences: {
        public_profile_enabled: true,
        public_city: 'Lahore',
        public_website: 'https://karobarpulse.example.com',
      },
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.preferences.public_profile_enabled, true);
  });

  await t.test('creates order, enforces unit decimal precision, idempotency replay & 409 conflict', async () => {
    currentActorSub = 'sub-owner';
    currentRole = 'OWNER';
    currentBranch = null;

    const badQty = await call(ownerToken, 'POST', '/orders', {
      items: [{ product_id: prodId, quantity: '1.5' }],
    });
    assert.equal(badQty.status, 400);
    assert.match(badQty.body.error, /decimal place/);

    const badDiscount = await call(ownerToken, 'POST', '/orders', {
      items: [{ product_id: prodId, quantity: '1' }],
      discount: '500.0000',
    });
    assert.equal(badDiscount.status, 400);
    assert.match(badDiscount.body.error, /discount/);

    const orderPayload = {
      items: [{ product_id: prodId, quantity: '2' }],
      discount: '40.0000',
      payment_method: 'CASH',
    };
    const oversell = await call(ownerToken, 'POST', '/orders', {
      items: [{ product_id: prodId, quantity: '11' }],
    });
    assert.equal(oversell.status, 409);
    assert.match(oversell.body.error, /Insufficient stock/);

    const r1 = await call(ownerToken, 'POST', '/orders', orderPayload, { 'Idempotency-Key': 'k-order-1' });
    assert.equal(r1.status, 201);
    assert.equal(r1.body.data.subtotal, '640.0000');
    assert.equal(r1.body.data.amount, '600.0000');
    assert.equal(r1.body.data.cost_total, '560.0000');
    assert.equal(productStock, '8.000');

    const replay = await call(ownerToken, 'POST', '/orders', orderPayload, { 'Idempotency-Key': 'k-order-1' });
    assert.equal(replay.status, 200);
    assert.equal(replay.headers.get('idempotency-replayed'), 'true');
    assert.equal(productStock, '8.000');

    const conflict = await call(ownerToken, 'POST', '/orders', { ...orderPayload, discount: '0' }, { 'Idempotency-Key': 'k-order-1' });
    assert.equal(conflict.status, 409);

    // Cancelling order restores stock once; repeat cancel returns 409 without double-restoring
    const cancelled = await call(ownerToken, 'POST', `/orders/${orderId}/cancel`, { reason: 'Customer cancelled' });
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.data.stock_restored, true);
    assert.equal(productStock, '10.000');

    const cancelledAgain = await call(ownerToken, 'POST', `/orders/${orderId}/cancel`, { reason: 'Duplicate cancel' });
    assert.equal(cancelledAgain.status, 409);
    assert.equal(productStock, '10.000');
  });

  await t.test('validates Phase 04 stock adjustment endpoint and product low_stock query', async () => {
    currentActorSub = 'sub-cashier';
    currentRole = 'CASHIER';
    currentBranch = branch1Id;

    assert.equal((await call(cashierToken, 'POST', `/catalog/products/${prodId}/adjust-stock`, {
      adjustment_type: 'ADD', quantity: '5', reason: 'Restock',
    })).status, 403);

    currentActorSub = 'sub-owner';
    currentRole = 'OWNER';
    currentBranch = null;

    assert.equal((await call(ownerToken, 'GET', '/catalog/products?low_stock=maybe')).status, 400);
    assert.equal((await call(ownerToken, 'POST', `/catalog/products/${prodId}/adjust-stock`, {
      adjustment_type: 'ADD', quantity: '1.5', reason: 'Bad decimal for PCS',
    })).status, 400);
    assert.equal((await call(ownerToken, 'POST', `/catalog/products/${prodId}/adjust-stock`, {
      adjustment_type: 'SUBTRACT', quantity: '50', reason: 'Too much',
    })).status, 409);

    const adj = await call(ownerToken, 'POST', `/catalog/products/${prodId}/adjust-stock`, {
      adjustment_type: 'ADD', quantity: '5', reason: 'Supplier delivery',
    });
    assert.equal(adj.status, 200);
    assert.equal(adj.body.data.current_stock, '15.000');
  });

  await t.test('enforces expense manager role, fixed categories, and branch restrictions', async () => {
    currentActorSub = 'sub-cashier';
    currentRole = 'CASHIER';
    currentBranch = branch1Id;

    assert.equal((await call(cashierToken, 'POST', '/expenses', {
      category: 'RENT', description: 'Shop rent', amount: '1000',
    })).status, 403);
    assert.equal((await call(cashierToken, 'GET', '/expenses')).status, 403);
    assert.equal((await call(cashierToken, 'GET', '/transactions?type=EXPENSE')).status, 403);
    assert.equal((await call(cashierToken, 'POST', '/orders', {
      branch_id: branch2Id,
      items: [{ product_id: prodId, quantity: '1' }],
    })).status, 403);

    currentActorSub = 'sub-owner';
    currentRole = 'OWNER';
    currentBranch = null;

    const badExp = await call(ownerToken, 'POST', '/expenses', {
      category: 'RENT', description: 'Shop rent', amount: '0',
    });
    assert.equal(badExp.status, 400);

    const okExp = await call(ownerToken, 'POST', '/expenses', {
      category: 'RENT',
      description: 'Monthly shop rent',
      amount: '45000',
      occurred_at: '2026-12-10',
    });
    assert.equal(okExp.status, 201);
    assert.equal(okExp.body.data.type, 'EXPENSE');
    assert.equal(okExp.body.data.amount, '45000.0000');
  });

  await t.test('validates Phase 05 dashboard queries, role access, and earnings math', async () => {
    currentActorSub = 'sub-cashier';
    currentRole = 'CASHIER';
    currentBranch = branch1Id;

    assert.equal((await call(cashierToken, 'GET', '/dashboards/spendings')).status, 403);
    assert.equal((await call(cashierToken, 'GET', '/dashboards/earnings')).status, 403);
    assert.equal((await call(cashierToken, 'GET', `/dashboards/orders?branch_id=${branch2Id}`)).status, 403);
    assert.equal((await call(cashierToken, 'GET', '/dashboards/orders?from=2026-12-10&to=2026-12-11')).status, 200);

    currentActorSub = 'sub-owner';
    currentRole = 'OWNER';
    currentBranch = null;

    assert.equal((await call(ownerToken, 'GET', '/dashboards/spendings?unknown=1')).status, 400);
    assert.equal((await call(ownerToken, 'GET', '/dashboards/orders?from=2026-02-30')).status, 400);
    assert.equal((await call(ownerToken, 'GET', '/dashboards/earnings?from=2026-12-12&to=2026-12-10')).status, 400);
    assert.equal((await call(ownerToken, 'GET', '/dashboards/earnings?from=2025-01-01&to=2026-12-10')).status, 400);

    const spend = await call(ownerToken, 'GET', '/dashboards/spendings?from=2026-12-10&to=2026-12-10');
    assert.equal(spend.status, 200);
    assert.equal(spend.body.data.kpis.total_spend.current, '250.0000');
    assert.equal(spend.body.data.kpis.total_spend.pct_change, '25.00');
    assert.equal(spend.body.data.by_category[0].share_pct, '100.00');

    const spendFiltered = await call(ownerToken, 'GET', `/dashboards/spendings?from=2026-12-10&to=2026-12-10&branch_id=${branch1Id}&category=RENT&status=ALL`);
    assert.equal(spendFiltered.status, 200);

    const ord = await call(ownerToken, 'GET', '/dashboards/orders?from=2026-12-10&to=2026-12-10');
    assert.equal(ord.status, 200);
    assert.equal(ord.body.data.kpis.average_order_value, '500.0000');

    const ordFiltered = await call(ownerToken, 'GET', `/dashboards/orders?from=2026-12-10&to=2026-12-10&branch_id=${branch1Id}&status=COMPLETED&payment_status=PAID`);
    assert.equal(ordFiltered.status, 200);

    const earn = await call(ownerToken, 'GET', '/dashboards/earnings?from=2026-12-10&to=2026-12-10');
    assert.equal(earn.status, 200);
    assert.equal(earn.body.data.kpis.gross_profit.current, '400.0000');
    assert.equal(earn.body.data.kpis.estimated_operating_earnings.current, '150.0000');
    assert.equal(earn.body.data.estimate_notice.is_incomplete, true);
    assert.equal(earn.body.data.estimate_notice.products_missing_cost_count, 1);

    const earnFiltered = await call(ownerToken, 'GET', `/dashboards/earnings?from=2026-12-10&to=2026-12-10&branch_id=${branch1Id}&category=RENT&status=COMPLETED_AND_PENDING`);
    assert.equal(earnFiltered.status, 200);
  });
});
