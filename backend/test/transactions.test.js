// Phase 03 API-level integration tests: orders (SALE), expenses (EXPENSE),
// idempotency, unit precision, role & branch enforcement, explicit actions, and tenant isolation.
// Run with:
//   RUN_DB_TESTS=1 node --env-file=.env --test test/transactions.test.js
const test = require('node:test');
const assert = require('node:assert');

const enabled = process.env.RUN_DB_TESTS === '1';

test('Phase 03 business_transactions (orders + expenses)', { skip: !enabled && 'set RUN_DB_TESTS=1 with a migrated test database' }, async (t) => {
  const { randomUUID } = require('crypto');
  const jwt = require('jsonwebtoken');
  const { loadConfig } = require('../src/config/env');
  const { createApp } = require('../src/app');
  const { pool } = require('../src/platform/database');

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

  const call = async (token, method, path, body, businessId, extraHeaders = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(businessId ? { 'X-Business-Id': businessId } : {}),
        ...extraHeaders,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, headers: res.headers, body: await res.json() };
  };

  const tokenOwner = await signup('owner');
  const tokenCashier = await signup('cashier');
  const tokenOtherBiz = await signup('other');

  const biz = (await call(tokenOwner, 'POST', '/businesses', { display_name: 'Phase 3 Store' })).body.data;
  const bizOther = (await call(tokenOtherBiz, 'POST', '/businesses', { display_name: 'Other Store' })).body.data;

  // Add second branch + cashier restricted to primary branch
  const secondBranch = (await call(tokenOwner, 'POST', '/business/branches', {
    branch_code: 'BR2',
    name: 'Branch Two',
  }, biz.id)).body.data;
  await call(tokenOwner, 'POST', '/business/members', {
    email: emails.cashier,
    role_code: 'CASHIER',
    branch_id: biz.primary_branch.id,
  }, biz.id);

  const units = (await call(tokenOwner, 'GET', '/catalog/units', undefined, biz.id)).body.data;
  const pcs = units.find((u) => u.code === 'PCS');
  const kg = units.find((u) => u.code === 'KG');

  const prodRice = (await call(tokenOwner, 'POST', '/catalog/products', {
    sku: 'RICE-1',
    name: 'Basmati Rice',
    unit_id: kg.id,
    default_selling_price: '320.0000',
    default_cost_price: '280.0000',
    current_stock: '5.000',
  }, biz.id)).body.data;

  const prodWater = (await call(tokenOwner, 'POST', '/catalog/products', {
    sku: 'WATER-1',
    name: 'Water Bottle',
    unit_id: pcs.id,
    default_selling_price: '90.0000',
    current_stock: '10',
  }, biz.id)).body.data; // no default_cost_price -> tests incomplete cost tracking

  const customer = (await call(tokenOwner, 'POST', '/parties/customers', {
    display_name: 'Ali Khan',
    email: 'ali@example.com',
  }, biz.id)).body.data;

  await t.test('validates unit decimal precision and duplicate products in orders', async () => {
    const badDec = await call(tokenOwner, 'POST', '/orders', {
      items: [{ product_id: prodWater.id, quantity: '1.5' }],
    }, biz.id);
    assert.equal(badDec.status, 400);

    const dupItem = await call(tokenOwner, 'POST', '/orders', {
      items: [
        { product_id: prodWater.id, quantity: '1' },
        { product_id: prodWater.id, quantity: '2' },
      ],
    }, biz.id);
    assert.equal(dupItem.status, 400);
  });

  let createdOrder;
  await t.test('creates SALE order with JSONB snapshots, cost tracking, and idempotency', async () => {
    const payload = {
      customer_id: customer.id,
      items: [
        { product_id: prodRice.id, quantity: '1.500' },
        { product_id: prodWater.id, quantity: '2' },
      ],
      discount: '20.0000',
      payment_method: 'CASH',
      transaction_status: 'PENDING',
      description: 'Counter pickup',
    };
    const r1 = await call(tokenOwner, 'POST', '/orders', payload, biz.id, { 'Idempotency-Key': 'ord-1' });
    assert.equal(r1.status, 201);
    createdOrder = r1.body.data;
    assert.equal(createdOrder.type, 'SALE');
    assert.equal(createdOrder.subtotal, '660.0000'); // 1.5*320 + 2*90 = 480 + 180
    assert.equal(createdOrder.discount, '20.0000');
    assert.equal(createdOrder.amount, '640.0000');
    assert.equal(createdOrder.cost_total, '420.0000'); // 1.5*280
    assert.equal(createdOrder.has_incomplete_cost, true);
    assert.equal(createdOrder.customer_name, 'Ali Khan');
    assert.equal(createdOrder.customer_email, 'ali@example.com');
    assert.equal(createdOrder.items.length, 2);
    assert.ok(createdOrder.public_tracking_token);

    // Same key + same payload -> 200 idempotent replay
    const r2 = await call(tokenOwner, 'POST', '/orders', payload, biz.id, { 'Idempotency-Key': 'ord-1' });
    assert.equal(r2.status, 200);
    assert.equal(r2.body.data.id, createdOrder.id);

    // Same key + different payload -> 409 Conflict
    const r3 = await call(tokenOwner, 'POST', '/orders', { ...payload, discount: '10.0000' }, biz.id, { 'Idempotency-Key': 'ord-1' });
    assert.equal(r3.status, 409);
  });

  await t.test('explicit order actions complete and cancel, enforcing cashier role limits', async () => {
    const completed = await call(tokenCashier, 'POST', `/orders/${createdOrder.id}/complete`, { payment_status: 'PAID' }, biz.id);
    assert.equal(completed.status, 200);
    assert.equal(completed.body.data.transaction_status, 'COMPLETED');

    // Cashier cannot cancel a COMPLETED order
    const cashierCancel = await call(tokenCashier, 'POST', `/orders/${createdOrder.id}/cancel`, { reason: 'Customer changed mind' }, biz.id);
    assert.equal(cashierCancel.status, 403);

    // Owner can cancel with reason and stock is restored once
    const ownerCancel = await call(tokenOwner, 'POST', `/orders/${createdOrder.id}/cancel`, {
      reason: 'Customer returned order',
      payment_status: 'REFUNDED',
    }, biz.id);
    assert.equal(ownerCancel.status, 200);
    assert.equal(ownerCancel.body.data.transaction_status, 'CANCELLED');
    assert.equal(ownerCancel.body.data.payment_status, 'REFUNDED');
    assert.equal(ownerCancel.body.data.stock_restored, true);

    const riceAfterCancel = (await call(tokenOwner, 'GET', `/catalog/products/${prodRice.id}`, undefined, biz.id)).body.data;
    assert.equal(riceAfterCancel.current_stock, '5.000');

    // Overselling is rejected by default (allow_negative_stock = false)
    const oversell = await call(tokenOwner, 'POST', '/orders', {
      items: [{ product_id: prodRice.id, quantity: '6.000' }],
    }, biz.id);
    assert.equal(oversell.status, 409);

    // Explicit stock adjustment works and rejects silent PATCH current_stock
    assert.equal((await call(tokenOwner, 'PATCH', `/catalog/products/${prodRice.id}`, { current_stock: '100' }, biz.id)).status, 400);
    const adj = await call(tokenOwner, 'POST', `/catalog/products/${prodRice.id}/adjust-stock`, {
      adjustment_type: 'ADD',
      quantity: '5.000',
      reason: 'Restocked bag',
    }, biz.id);
    assert.equal(adj.status, 200);
    assert.equal(adj.body.data.current_stock, '10.000');
  });

  await t.test('expenses require manager/owner, fixed categories, positive amount, and support explicit actions', async () => {
    const cashierExp = await call(tokenCashier, 'POST', '/expenses', {
      category: 'UTILITIES',
      description: 'Electricity bill',
      amount: '5000',
    }, biz.id);
    assert.equal(cashierExp.status, 403);

    const badCat = await call(tokenOwner, 'POST', '/expenses', {
      category: 'INVALID_CAT',
      description: 'Something',
      amount: '100',
    }, biz.id);
    assert.equal(badCat.status, 400);

    const exp = await call(tokenOwner, 'POST', '/expenses', {
      branch_id: secondBranch.id,
      category: 'UTILITIES',
      description: 'Electricity bill December',
      amount: '12500.50',
      payment_status: 'UNPAID',
      occurred_at: '2026-12-10',
    }, biz.id, { 'Idempotency-Key': 'exp-1' });
    assert.equal(exp.status, 201);
    assert.equal(exp.body.data.type, 'EXPENSE');
    assert.equal(exp.body.data.amount, '12500.5000');
    assert.deepEqual(exp.body.data.items, []);

    const paid = await call(tokenOwner, 'POST', `/expenses/${exp.body.data.id}/mark-paid`, { payment_method: 'BANK_TRANSFER' }, biz.id);
    assert.equal(paid.status, 200);
    assert.equal(paid.body.data.payment_status, 'PAID');

    // Branch-restricted cashier cannot query second branch or view expenses
    assert.equal((await call(tokenCashier, 'GET', `/orders?branch_id=${secondBranch.id}`, undefined, biz.id)).status, 403);
    assert.equal((await call(tokenCashier, 'GET', '/expenses', undefined, biz.id)).status, 403);
    assert.equal((await call(tokenCashier, 'GET', '/transactions?type=EXPENSE', undefined, biz.id)).status, 403);

    // Other tenant cannot read business transactions
    assert.equal((await call(tokenOtherBiz, 'GET', `/orders/${createdOrder.id}`, undefined, bizOther.id)).status, 404);
  });

  await t.test('Phase 06 store wallet accounts, pending wallet orders, focal approvals, and wallet analytics', async () => {
    const accRes = await call(tokenOwner, 'POST', '/business/payment-accounts', {
      label: 'Primary JazzCash',
      provider: 'JAZZCASH',
      account_title: 'Karobar Store',
      account_number: '0300-5556667',
    }, biz.id);
    assert.equal(accRes.status, 201);
    const accId = accRes.body.data.id;

    const proofKey = `businesses/${biz.id}/payment-proofs/202612/${randomUUID()}.png`;
    const ordRes = await call(tokenCashier, 'POST', '/orders', {
      items: [{ product_id: prodRice.id, quantity: '1.000' }],
      payment_method: 'MOBILE_WALLET',
      payment_account_id: accId,
      payment_proof_s3_key: proofKey,
    }, biz.id, { 'Idempotency-Key': 'wallet-db-1' });
    assert.equal(ordRes.status, 201);
    assert.equal(ordRes.body.data.transaction_status, 'PENDING');
    assert.equal(ordRes.body.data.payment_status, 'UNPAID');
    assert.equal(ordRes.body.data.payment_approval_status, 'PENDING_APPROVAL');

    // Non-focal cashier cannot approve
    assert.equal((await call(tokenCashier, 'POST', `/orders/${ordRes.body.data.id}/approve-payment`, {}, biz.id)).status, 403);

    // Owner approves -> becomes COMPLETED + PAID + APPROVED
    const approved = await call(tokenOwner, 'POST', `/orders/${ordRes.body.data.id}/approve-payment`, { note: 'Verified' }, biz.id);
    assert.equal(approved.status, 200);
    assert.equal(approved.body.data.transaction_status, 'COMPLETED');
    assert.equal(approved.body.data.payment_status, 'PAID');
    assert.equal(approved.body.data.payment_approval_status, 'APPROVED');

    const wallets = await call(tokenOwner, 'GET', '/dashboards/wallets', undefined, biz.id);
    assert.equal(wallets.status, 200);
    assert.ok(Number(wallets.body.data.kpis.total_wallet_received.current) > 0);
  });
});
