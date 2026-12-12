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
    const isRaw = Buffer.isBuffer(body);
    const payload = body === undefined ? null : isRaw ? body : Buffer.from(JSON.stringify(body), 'utf8');
    const reqHeaders = {};
    for (const [k, v] of Object.entries(headers)) reqHeaders[k.toLowerCase()] = String(v);
    if (payload) {
      if (!isRaw && !reqHeaders['content-type']) reqHeaders['content-type'] = 'application/json';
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
  let currentPreferences = { payment_accounts: [], payment_focal_user_ids: [] };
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
      if (s.startsWith('SELECT t.*, b.name AS branch_name') && s.includes('WHERE t.business_id = $1 AND t.id = $2')) {
        const row = insertedTx.get(params[1]);
        return {
          rows: row && row.business_id === params[0]
            ? [{ ...row, branch_name: 'Main Branch', created_by_name: 'Owner User', payment_approved_by_name: null }]
            : [],
        };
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
        const generatedId = insertedTx.has(orderId) ? randomUUID() : orderId;
        const row = isSale ? {
          id: generatedId,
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
          payment_account_id: params[17] ?? null,
          payment_account_label: params[18] ?? null,
          payment_account_provider: params[19] ?? null,
          payment_proof_s3_key: params[20] ?? null,
          payment_approval_status: params[21] ?? 'NOT_REQUIRED',
          email_status: JSON.parse(params[22]),
          idempotency_key: params[23],
          request_hash: params[24],
          public_tracking_token: params[25],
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
        return { rows: [{ id: randomUUID(), business_id: bizId, preferences: currentPreferences }] };
      }
      if (s.startsWith('SELECT preferences FROM business_settings WHERE business_id = $1')) {
        return { rows: [{ preferences: currentPreferences }] };
      }
      if (s.startsWith('UPDATE business_settings SET preferences = $2')) {
        currentPreferences = JSON.parse(params[1]);
        return { rows: [{ id: randomUUID(), business_id: bizId, preferences: currentPreferences }] };
      }
      if (s.startsWith('SELECT user_id FROM business_memberships WHERE business_id = $1')) {
        const requested = params[1] || [];
        return {
          rows: requested
            .filter((uid) => uid === ownerAppUserId || uid === cashierAppUserId)
            .map((uid) => ({ user_id: uid })),
        };
      }
      if (s.startsWith('SELECT m.user_id, m.role_code, u.full_name')) {
        const requested = params[1] || [];
        return {
          rows: requested
            .filter((uid) => uid === ownerAppUserId || uid === cashierAppUserId)
            .map((uid) => ({
              user_id: uid,
              role_code: uid === ownerAppUserId ? 'OWNER' : 'CASHIER',
              full_name: uid === ownerAppUserId ? 'Owner User' : 'Cashier User',
              email: uid === ownerAppUserId ? 'owner@test.local' : 'cashier@test.local',
            })),
        };
      }
      if (s.startsWith("UPDATE business_transactions SET transaction_status = 'COMPLETED'") && s.includes("payment_approval_status = 'APPROVED'")) {
        const row = insertedTx.get(params[1]);
        const updated = {
          ...row,
          transaction_status: 'COMPLETED',
          payment_status: 'PAID',
          payment_approval_status: 'APPROVED',
          payment_approved_by: params[2],
          payment_approved_at: new Date().toISOString(),
          payment_approval_note: params[3],
        };
        insertedTx.set(row.id, updated);
        return { rows: [updated] };
      }
      if (s.startsWith("UPDATE business_transactions SET transaction_status = 'PENDING'") && s.includes("payment_approval_status = 'REJECTED'")) {
        const row = insertedTx.get(params[1]);
        const updated = {
          ...row,
          transaction_status: 'PENDING',
          payment_status: 'UNPAID',
          payment_approval_status: 'REJECTED',
          payment_approved_by: params[2],
          payment_approved_at: new Date().toISOString(),
          payment_approval_note: params[3],
        };
        insertedTx.set(row.id, updated);
        return { rows: [updated] };
      }
      if (s.startsWith('UPDATE business_transactions SET payment_account_id = $3')) {
        const row = insertedTx.get(params[1]);
        const updated = {
          ...row,
          payment_account_id: params[2],
          payment_account_label: params[3],
          payment_account_provider: params[4],
          payment_proof_s3_key: params[5],
          payment_approval_status: 'PENDING_APPROVAL',
          payment_approved_by: null,
          payment_approved_at: null,
          payment_approval_note: null,
        };
        insertedTx.set(row.id, updated);
        return { rows: [updated] };
      }
      if (s.includes('AS curr_wallet_received')) {
        return {
          rows: [{
            curr_wallet_received: '640.0000',
            prev_wallet_received: '320.0000',
            curr_verified_wallet_orders: 2,
            prev_verified_wallet_orders: 1,
            curr_other_received: '320.0000',
            prev_other_received: '0.0000',
            curr_pending_amount: '320.0000',
            curr_pending_count: 1,
            curr_rejected_amount: '0.0000',
            curr_rejected_count: 0,
          }],
        };
      }
      if (s.includes('GROUP BY t.payment_account_id')) {
        const firstAcc = currentPreferences.payment_accounts?.[0];
        return {
          rows: firstAcc ? [{
            payment_account_id: firstAcc.id,
            payment_account_label: firstAcc.label,
            payment_account_provider: firstAcc.provider,
            received_amount: '640.0000',
            received_count: 2,
            pending_amount: '320.0000',
            pending_count: 1,
            rejected_count: 0,
          }] : [],
        };
      }
      if (s.includes('AS wallet_received')) {
        return {
          rows: [{
            date: '2026-12-10',
            wallet_received: '640.0000',
            cash_received: '320.0000',
            pending_approval_amount: '320.0000',
          }],
        };
      }
      if (s.includes("t.payment_approval_status = 'PENDING_APPROVAL'") && s.includes('LIMIT 25')) {
        return {
          rows: [...insertedTx.values()].filter(
            (r) => r.transaction_status === 'PENDING' && r.payment_approval_status === 'PENDING_APPROVAL'
          ),
        };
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
    S3_BUCKET: 'karobar-media-test',
    S3_REGION: 'ap-south-1',
  });
  const app = createApp(config);
  const uploadedS3Objects = [];
  app.locals.s3Override = {
    PutObjectCommand: class { constructor(input) { this.input = input; } },
    GetObjectCommand: class { constructor(input) { this.input = input; } },
    client: {
      async send(cmd) {
        uploadedS3Objects.push(cmd.input);
        return { ETag: '"mock-etag"' };
      },
    },
    async getSignedUrl(_client, cmd) {
      return `https://s3.mock.local/${cmd.input.Bucket}/${cmd.input.Key}?sig=test`;
    },
  };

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
    assert.equal(r4.status, 403);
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

  await t.test('validates Phase 06 S3 uploads, store wallets, focal approvals, wallet order gating, and wallet analytics', async () => {
    currentActorSub = 'sub-owner';
    currentRole = 'OWNER';
    currentBranch = null;

    // 1. S3 presign upload & magic byte check
    const badPresign = await call(ownerToken, 'POST', '/files/presign-upload', {
      purpose: 'PAYMENT_PROOF',
      content_type: 'image/svg+xml',
      file_size: 1024,
    });
    assert.equal(badPresign.status, 400);

    const okPresign = await call(ownerToken, 'POST', '/files/presign-upload', {
      purpose: 'PRODUCT_IMAGE',
      content_type: 'image/png',
      file_size: 2048,
      file_name: 'rice.png',
    });
    assert.equal(okPresign.status, 201);
    assert.ok(okPresign.body.data.object_key.startsWith(`businesses/${bizId}/products/`));
    assert.ok(okPresign.body.data.upload_url.includes(okPresign.body.data.object_key));

    // Direct proxy upload rejects spoofed magic bytes
    const spoofedUpload = await call(
      ownerToken,
      'POST',
      '/files/upload',
      Buffer.from('not-a-real-png', 'utf8'),
      { 'Content-Type': 'image/png', 'X-Upload-Purpose': 'PAYMENT_PROOF' }
    );
    assert.equal(spoofedUpload.status, 400);

    // Direct proxy upload accepts valid PNG header
    const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const okProofUpload = await call(
      ownerToken,
      'POST',
      '/files/upload',
      validPng,
      { 'Content-Type': 'image/png', 'X-Upload-Purpose': 'PAYMENT_PROOF' }
    );
    assert.equal(okProofUpload.status, 201);
    const proofKey = okProofUpload.body.data.object_key;
    assert.ok(proofKey.startsWith(`businesses/${bizId}/payment-proofs/`));
    assert.equal(uploadedS3Objects.length, 1);

    // Cross-tenant key inspection must fail
    const foreignKey = `businesses/${randomUUID()}/payment-proofs/202612/${randomUUID()}.png`;
    const badView = await call(ownerToken, 'GET', `/files/presign-view?key=${encodeURIComponent(foreignKey)}`);
    assert.equal(badView.status, 400);

    const okView = await call(ownerToken, 'GET', `/files/presign-view?key=${encodeURIComponent(proofKey)}`);
    assert.equal(okView.status, 200);
    assert.ok(okView.body.data.view_url.includes(proofKey));

    // Product image key validation rejects foreign tenant keys
    const badProd = await call(ownerToken, 'POST', '/catalog/products', {
      sku: 'TEST-IMG-1',
      name: 'Packaged Flour',
      unit_id: randomUUID(),
      default_selling_price: '250',
      image_s3_key: foreignKey,
    });
    assert.equal(badProd.status, 400);

    // 2. Store payment accounts CRUD
    const badAcc = await call(ownerToken, 'POST', '/business/payment-accounts', {
      label: 'Bad Wallet',
      provider: 'CRYPTO_UNKNOWN',
      account_title: 'Owner',
      account_number: '03001234567',
    });
    assert.equal(badAcc.status, 400);

    const jazzAccRes = await call(ownerToken, 'POST', '/business/payment-accounts', {
      label: 'Main JazzCash Counter 1',
      provider: 'JAZZCASH',
      account_title: 'Khan Traders',
      account_number: '0300-1234567',
      instructions: 'Attach receipt screenshot',
    });
    assert.equal(jazzAccRes.status, 201);
    const jazzAccountId = jazzAccRes.body.data.id;

    // Non-owner cannot add payment accounts
    currentActorSub = 'sub-cashier';
    currentRole = 'CASHIER';
    currentBranch = branch1Id;
    assert.equal((await call(cashierToken, 'POST', '/business/payment-accounts', {
      label: 'Unauthorized',
      provider: 'EASYPAISA',
      account_title: 'Test',
      account_number: '0345-1234567',
    })).status, 403);

    // Cashier also cannot view wallets dashboard before focal designation
    assert.equal((await call(cashierToken, 'GET', '/dashboards/wallets')).status, 403);

    // 3. Wallet order requires account + screenshot + forces PENDING/UNPAID
    const missingProofOrd = await call(cashierToken, 'POST', '/orders', {
      items: [{ product_id: prodId, quantity: '1' }],
      payment_method: 'MOBILE_WALLET',
      payment_account_id: jazzAccountId,
    }, { 'Idempotency-Key': 'wallet-missing-proof' });
    assert.equal(missingProofOrd.status, 400);

    const forceCompleteOrd = await call(cashierToken, 'POST', '/orders', {
      items: [{ product_id: prodId, quantity: '1' }],
      payment_method: 'MOBILE_WALLET',
      payment_account_id: jazzAccountId,
      payment_proof_s3_key: proofKey,
      transaction_status: 'COMPLETED',
    }, { 'Idempotency-Key': 'wallet-try-complete' });
    assert.equal(forceCompleteOrd.status, 400);

    const walletOrd = await call(cashierToken, 'POST', '/orders', {
      items: [{ product_id: prodId, quantity: '1' }],
      payment_method: 'MOBILE_WALLET',
      payment_account_id: jazzAccountId,
      payment_proof_s3_key: proofKey,
    }, { 'Idempotency-Key': 'wallet-valid-1' });
    assert.equal(walletOrd.status, 201);
    assert.equal(walletOrd.body.data.transaction_status, 'PENDING');
    assert.equal(walletOrd.body.data.payment_status, 'UNPAID');
    assert.equal(walletOrd.body.data.payment_approval_status, 'PENDING_APPROVAL');
    const pendingWalletOrderId = walletOrd.body.data.id;

    // Cannot bypass approval via /complete or /payment
    assert.equal((await call(cashierToken, 'POST', `/orders/${pendingWalletOrderId}/complete`, { payment_status: 'PAID' })).status, 409);
    assert.equal((await call(cashierToken, 'POST', `/orders/${pendingWalletOrderId}/payment`, { payment_status: 'PAID' })).status, 409);

    // Non-owner, non-focal cashier cannot approve or reject
    assert.equal((await call(cashierToken, 'POST', `/orders/${pendingWalletOrderId}/approve-payment`, {})).status, 403);
    assert.equal((await call(cashierToken, 'POST', `/orders/${pendingWalletOrderId}/reject-payment`, { reason: 'Blur' })).status, 403);

    // 4. Owner designates Cashier as Focal Person, then Focal Person can verify wallets & reject/approve
    currentActorSub = 'sub-owner';
    currentRole = 'OWNER';
    currentBranch = null;

    const badFocals = await call(ownerToken, 'PUT', '/business/payment-focals', {
      user_ids: [randomUUID()],
    });
    assert.equal(badFocals.status, 400);

    const setFocals = await call(ownerToken, 'PUT', '/business/payment-focals', {
      user_ids: [cashierAppUserId],
    });
    assert.equal(setFocals.status, 200);
    assert.deepEqual(setFocals.body.data.focal_user_ids, [cashierAppUserId]);

    // Switch back to Cashier (now Focal Person)
    currentActorSub = 'sub-cashier';
    currentRole = 'CASHIER';
    currentBranch = branch1Id;

    const focalWallets = await call(cashierToken, 'GET', '/dashboards/wallets?from=2026-12-10&to=2026-12-10');
    assert.equal(focalWallets.status, 200);
    assert.equal(focalWallets.body.data.can_approve_payments, true);
    assert.equal(focalWallets.body.data.by_wallet[0].share_pct, '100.00');

    // Reject then resubmit then approve
    const rejected = await call(cashierToken, 'POST', `/orders/${pendingWalletOrderId}/reject-payment`, {
      reason: 'Screenshot cropped amount',
    });
    assert.equal(rejected.status, 200);
    assert.equal(rejected.body.data.transaction_status, 'PENDING');
    assert.equal(rejected.body.data.payment_status, 'UNPAID');
    assert.equal(rejected.body.data.payment_approval_status, 'REJECTED');

    const resubmitted = await call(cashierToken, 'POST', `/orders/${pendingWalletOrderId}/resubmit-payment`, {
      payment_account_id: jazzAccountId,
      payment_proof_s3_key: proofKey,
    });
    assert.equal(resubmitted.status, 200);
    assert.equal(resubmitted.body.data.payment_approval_status, 'PENDING_APPROVAL');

    const approved = await call(cashierToken, 'POST', `/orders/${pendingWalletOrderId}/approve-payment`, {
      note: 'Verified in JazzCash portal',
    });
    assert.equal(approved.status, 200);
    assert.equal(approved.body.data.transaction_status, 'COMPLETED');
    assert.equal(approved.body.data.payment_status, 'PAID');
    assert.equal(approved.body.data.payment_approval_status, 'APPROVED');
  });

  await t.test('validates owner-only Discover directory and stock purchase API contracts', async () => {
    currentActorSub = 'sub-owner';
    currentRole = 'OWNER';
    currentBranch = null;

    assert.equal((await call(ownerToken, 'GET', '/discover/businesses?unknown=1')).status, 400);
    assert.equal((await call(ownerToken, 'GET', '/discover/businesses?business_type=INVALID')).status, 400);
    assert.equal((await call(ownerToken, 'GET', '/discover/businesses/not-a-uuid/products')).status, 400);

    const directory = await call(ownerToken, 'GET', '/discover/businesses');
    assert.equal(directory.status, 200);
    assert.deepEqual(directory.body.data, []);

    const invalidOrder = await call(ownerToken, 'POST', '/discover/purchases', {
      seller_business_id: randomUUID(),
      items: [{ product_id: prodId, quantity: '0' }],
      payment_method: 'CASH',
      payment_status: 'UNPAID',
    }, { 'Idempotency-Key': 'discover-invalid-quantity' });
    assert.equal(invalidOrder.status, 400);

    const missingKey = await call(ownerToken, 'POST', '/discover/purchases', {
      seller_business_id: randomUUID(),
      items: [{ product_id: prodId, quantity: '1' }],
      payment_method: 'CASH',
      payment_status: 'UNPAID',
    });
    assert.equal(missingKey.status, 400);

    currentRole = 'MANAGER';
    assert.equal((await call(ownerToken, 'GET', '/discover/businesses')).status, 403);
    currentRole = 'OWNER';
  });

  await t.test('validates BUSINESS_LOGO S3 upload (PNG/JPEG only) and logo_s3_key in business_settings', async () => {
    currentActorSub = 'sub-owner';
    currentRole = 'OWNER';
    currentBranch = null;

    const badWebp = await call(ownerToken, 'POST', '/files/presign-upload', {
      purpose: 'BUSINESS_LOGO',
      content_type: 'image/webp',
      file_size: 2048,
      file_name: 'logo.webp',
    });
    assert.equal(badWebp.status, 400);

    const presignPng = await call(ownerToken, 'POST', '/files/presign-upload', {
      purpose: 'BUSINESS_LOGO',
      content_type: 'image/png',
      file_size: 4096,
      file_name: 'logo.png',
    });
    assert.equal(presignPng.status, 201);
    const logoKey = presignPng.body.data.object_key;
    assert.match(logoKey, new RegExp(`^businesses/${bizId}/logos/\\d{6}/[0-9a-f-]+\\.png$`));

    const saved = await call(ownerToken, 'PATCH', '/business/settings', {
      preferences: { logo_s3_key: logoKey },
    });
    assert.equal(saved.status, 200);
    assert.equal(saved.body.data.preferences.logo_s3_key, logoKey);
  });
});
