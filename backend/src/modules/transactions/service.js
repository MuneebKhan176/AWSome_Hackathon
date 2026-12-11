const crypto = require('crypto');
const { withTenant } = require('../../platform/database');
const { writeAudit } = require('../../platform/audit');
const { badRequest, forbidden, notFound, conflict, registerConflictMessages } = require('../../platform/http/errors');
const { assertTenantKey } = require('../../platform/storage/s3');
const { DIGITAL_WALLET_METHODS } = require('./constants');
const {
  MONEY_SCALE,
  QTY_SCALE,
  parseFixed,
  formatFixed,
  subMoney,
  sumMoney,
  addQty,
  subQty,
  compareFixed,
  mulQtyByPrice,
  significantDecimalPlaces,
} = require('../../platform/math/decimal');

registerConflictMessages({
  business_transactions_reference_unique: 'A transaction with this reference number already exists',
  business_transactions_branch_fk: 'Branch does not exist in this business',
  business_transactions_customer_fk: 'Customer does not exist in this business',
  business_transactions_idempotency_unique: 'Duplicate idempotency key for this business',
  business_transactions_sale_rule: 'Sale transaction violates order rules',
  business_transactions_expense_rule: 'Expense transaction violates expense rules',
  business_transactions_amounts_check: 'Transaction amounts must be valid non-negative numbers',
  business_transactions_cancellation_rule: 'Cancellation details are incomplete',
  business_transactions_wallet_approval_rule: 'Wallet account and payment screenshot are required for payment verification',
  business_transactions_pending_approval_not_paid: 'Orders pending payment approval cannot be marked completed or paid',
});

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const likeEscape = (s) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    const sorted = {};
    for (const key of Object.keys(value).sort()) {
      if (value[key] !== undefined) sorted[key] = canonicalize(value[key]);
    }
    return sorted;
  }
  return value;
}

function computeRequestHash(type, payload) {
  const canonical = JSON.stringify({ type, payload: canonicalize(payload) });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

function businessDayStamp(timezone = 'Asia/Karachi') {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone || 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  return parts.replaceAll('-', '');
}

function generateReferenceNo(prefix, timezone) {
  const ymd = businessDayStamp(timezone);
  const suffix = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `${prefix}-${ymd}-${suffix}`;
}

async function resolveBranchId(client, ctx, requestedBranchId, { requireExplicit = false } = {}) {
  if (ctx.branchId) {
    if (requestedBranchId && requestedBranchId !== ctx.branchId) {
      throw forbidden('You can only record transactions for your assigned branch');
    }
    const branch = (await client.query(
      'SELECT id, status FROM business_branches WHERE business_id = $1 AND id = $2',
      [ctx.businessId, ctx.branchId]
    )).rows[0];
    if (!branch || branch.status !== 'ACTIVE') {
      throw badRequest('Your assigned branch is not active');
    }
    return branch.id;
  }

  if (requestedBranchId) {
    const branch = (await client.query(
      'SELECT id, status FROM business_branches WHERE business_id = $1 AND id = $2',
      [ctx.businessId, requestedBranchId]
    )).rows[0];
    if (!branch) throw badRequest('Branch does not exist in this business');
    if (branch.status !== 'ACTIVE') throw badRequest('Branch is inactive');
    return branch.id;
  }

  if (requireExplicit) {
    throw badRequest('branch_id is required');
  }

  const primary = (await client.query(
    `SELECT id FROM business_branches
      WHERE business_id = $1 AND is_primary = true AND status = 'ACTIVE'
      LIMIT 1`,
    [ctx.businessId]
  )).rows[0];
  if (!primary) throw badRequest('No active primary branch found; specify branch_id');
  return primary.id;
}

function validateOccurredAt(occurredAt, maxFutureMs = 5 * 60 * 1000) {
  if (!occurredAt) return null;
  const ms = Date.parse(occurredAt);
  if (!Number.isFinite(ms)) throw badRequest('occurred_at must be a valid timestamp');
  if (ms > Date.now() + maxFutureMs) {
    throw badRequest('occurred_at cannot be in the future');
  }
  return new Date(ms).toISOString();
}

async function checkIdempotency(client, businessId, idempotencyKey, requestHash) {
  if (!idempotencyKey) return null;
  const existing = (await client.query(
    'SELECT * FROM business_transactions WHERE business_id = $1 AND idempotency_key = $2',
    [businessId, idempotencyKey]
  )).rows[0];
  if (!existing) return null;
  if (existing.request_hash !== requestHash) {
    throw conflict('Idempotency-Key was already used with a different request payload');
  }
  return existing;
}

async function insertWithIdempotency(client, sql, params, businessId, idempotencyKey, requestHash) {
  if (!idempotencyKey) {
    return { row: (await client.query(sql, params)).rows[0], replayed: false };
  }
  await client.query('SAVEPOINT sp_tx_insert');
  try {
    const row = (await client.query(sql, params)).rows[0];
    await client.query('RELEASE SAVEPOINT sp_tx_insert');
    return { row, replayed: false };
  } catch (err) {
    await client.query('ROLLBACK TO SAVEPOINT sp_tx_insert');
    if (err.code === '23505' && err.constraint === 'business_transactions_idempotency_unique') {
      const existing = await checkIdempotency(client, businessId, idempotencyKey, requestHash);
      if (existing) return { row: existing, replayed: true };
    }
    throw err;
  }
}

async function createOrder(ctx, body, idempotencyKey, config) {
  if (config?.operations?.idempotencyRequired && !idempotencyKey) {
    throw badRequest('Idempotency-Key header is required when creating orders');
  }

  const occurredAt = validateOccurredAt(body.occurred_at, 5 * 60 * 1000);
  const requestHash = computeRequestHash('SALE', body);

  return withTenant(ctx, async (c) => {
    const replay = await checkIdempotency(c, ctx.businessId, idempotencyKey, requestHash);
    if (replay) return { transaction: replay, replayed: true };

    const branchId = await resolveBranchId(c, ctx, body.branch_id, {
      requireExplicit: config?.operations?.defaultBranchRequired,
    });

    let customerId = null;
    let customerName = body.customer_name ?? null;
    let customerEmail = body.customer_email ?? null;
    let customerPhone = body.customer_phone ?? null;

    if (body.customer_id) {
      if (body.customer_name !== undefined || body.customer_email !== undefined || body.customer_phone !== undefined) {
        throw badRequest('Do not provide walk-in customer details when customer_id is selected');
      }
      const customer = (await c.query(
        'SELECT id, display_name, email, phone, status FROM customers WHERE business_id = $1 AND id = $2',
        [ctx.businessId, body.customer_id]
      )).rows[0];
      if (!customer) throw badRequest('Customer does not exist in this business');
      if (customer.status !== 'ACTIVE') throw badRequest('Customer is inactive');
      customerId = customer.id;
      customerName = customer.display_name;
      customerEmail = customer.email;
      customerPhone = customer.phone;
    }

    const seenProducts = new Set();
    for (const item of body.items) {
      if (seenProducts.has(item.product_id)) {
        throw badRequest('Combine duplicate products into a single line item');
      }
      seenProducts.add(item.product_id);
    }

    const sortedProductIds = [...seenProducts].sort();
    const productRows = (await c.query(
      `SELECT p.id, p.sku, p.name, p.is_active, p.track_inventory, p.current_stock,
              p.default_selling_price, p.default_cost_price,
              u.code AS unit_code, u.decimal_places
         FROM products p
         JOIN units_of_measure u ON u.business_id = p.business_id AND u.id = p.unit_id
        WHERE p.business_id = $1 AND p.id = ANY($2::uuid[])
        ORDER BY p.id
        FOR UPDATE OF p`,
      [ctx.businessId, sortedProductIds]
    )).rows;

    const settingsRow = (await c.query(
      'SELECT allow_negative_stock FROM business_settings WHERE business_id = $1',
      [ctx.businessId]
    )).rows[0];
    const allowNegativeStock = settingsRow
      ? Boolean(settingsRow.allow_negative_stock)
      : Boolean(config?.operations?.allowNegativeStockDefault);

    const productMap = new Map(productRows.map((p) => [p.id, p]));
    const snapshots = [];
    const lineTotals = [];
    const lineCostTotals = [];
    const stockUpdates = [];
    let hasIncompleteCost = false;

    for (const item of body.items) {
      const product = productMap.get(item.product_id);
      if (!product) throw badRequest(`Product ${item.product_id} does not exist in this business`);
      if (!product.is_active) throw badRequest(`Product ${product.name} is inactive`);

      const decPlaces = significantDecimalPlaces(item.quantity);
      if (decPlaces > product.decimal_places) {
        throw badRequest(
          `Quantity for ${product.name} (${product.unit_code}) allows at most ${product.decimal_places} decimal place(s)`
        );
      }

      const qtyFormatted = formatFixed(parseFixed(item.quantity, QTY_SCALE), QTY_SCALE);
      if (product.track_inventory) {
        const nextStock = subQty(product.current_stock, qtyFormatted);
        if (!allowNegativeStock && compareFixed(nextStock, '0', QTY_SCALE) < 0) {
          throw conflict(
            `Insufficient stock for ${product.name} (${product.sku}): available ${product.current_stock}, requested ${qtyFormatted}`
          );
        }
        stockUpdates.push({ id: product.id, nextStock });
      }

      const sellingPrice = formatFixed(
        parseFixed(item.unit_price !== undefined ? item.unit_price : product.default_selling_price, MONEY_SCALE),
        MONEY_SCALE
      );
      const lineTotal = mulQtyByPrice(qtyFormatted, sellingPrice);
      lineTotals.push(lineTotal);

      const hasCostPrice = product.default_cost_price !== null;
      let costPrice = null;
      let lineCostTotal = null;
      if (hasCostPrice) {
        costPrice = formatFixed(parseFixed(product.default_cost_price, MONEY_SCALE), MONEY_SCALE);
        lineCostTotal = mulQtyByPrice(qtyFormatted, costPrice);
        lineCostTotals.push(lineCostTotal);
      } else {
        hasIncompleteCost = true;
      }

      snapshots.push({
        product_id: product.id,
        sku: product.sku,
        product_name: product.name,
        unit_code: product.unit_code,
        quantity: qtyFormatted,
        stock_tracked: Boolean(product.track_inventory),
        selling_price: sellingPrice,
        catalog_selling_price: product.default_selling_price,
        cost_price: costPrice,
        has_cost_price: hasCostPrice,
        line_total: lineTotal,
        line_cost_total: lineCostTotal,
      });
    }

    const subtotal = sumMoney(lineTotals);
    const discount = formatFixed(parseFixed(body.discount ?? '0', MONEY_SCALE), MONEY_SCALE);
    if (compareFixed(discount, subtotal, MONEY_SCALE) > 0) {
      throw badRequest('discount cannot exceed subtotal');
    }
    const amount = subMoney(subtotal, discount);
    const costTotal = sumMoney(lineCostTotals);

    const paymentMethod = body.payment_method || 'CASH';
    const hasWalletFields = Boolean(body.payment_account_id) || Boolean(body.payment_proof_s3_key);
    const isDigitalWallet = DIGITAL_WALLET_METHODS.includes(paymentMethod);

    if (!isDigitalWallet && hasWalletFields) {
      throw badRequest(`${paymentMethod} orders do not use a wallet account or payment screenshot; select MOBILE_WALLET, BANK_TRANSFER, or CARD`);
    }

    let paymentStatus = body.payment_status || (paymentMethod === 'CREDIT' ? 'UNPAID' : 'PAID');
    let transactionStatus = body.transaction_status || 'COMPLETED';
    let paymentAccountId = null;
    let paymentAccountLabel = null;
    let paymentAccountProvider = null;
    let paymentProofS3Key = null;
    let paymentApprovalStatus = 'NOT_REQUIRED';

    if (isDigitalWallet) {
      if (!body.payment_account_id) {
        throw badRequest('Select a store wallet/account (payment_account_id) for digital payment');
      }
      if (!body.payment_proof_s3_key) {
        throw badRequest('Attach a payment screenshot (payment_proof_s3_key) before submitting this order');
      }
      assertTenantKey(ctx.businessId, body.payment_proof_s3_key, ['payment-proofs']);

      const prefsRow = (await c.query(
        'SELECT preferences FROM business_settings WHERE business_id = $1',
        [ctx.businessId]
      )).rows[0];
      const accounts = Array.isArray(prefsRow?.preferences?.payment_accounts)
        ? prefsRow.preferences.payment_accounts
        : [];
      const account = accounts.find((a) => a.id === body.payment_account_id);
      if (!account) {
        throw badRequest('Selected payment account does not exist for this business');
      }
      if (account.is_active === false) {
        throw badRequest('Selected payment account is inactive');
      }

      if (body.transaction_status === 'COMPLETED') {
        throw badRequest('Orders with payment proof must stay PENDING until approved by the owner or focal person');
      }
      if (body.payment_status === 'PAID' || body.payment_status === 'PARTIAL') {
        throw badRequest('Payment is only added after owner or focal person approval');
      }

      transactionStatus = 'PENDING';
      paymentStatus = 'UNPAID';
      paymentApprovalStatus = 'PENDING_APPROVAL';
      paymentAccountId = account.id;
      paymentAccountLabel = account.label;
      paymentAccountProvider = account.provider;
      paymentProofS3Key = body.payment_proof_s3_key;
    }

    const referenceNo = generateReferenceNo('SAL', ctx.timezone);
    const publicTrackingToken = crypto.randomBytes(24).toString('base64url');
    const emailStatus = { owner_sent: false, customer_sent: false, queue_state: 'PENDING' };

    const insertSql = `
      INSERT INTO business_transactions (
        business_id, branch_id, type, reference_no,
        customer_id, customer_name, customer_email, customer_phone,
        items, category, description,
        subtotal, discount, amount, cost_total, has_incomplete_cost,
        payment_method, payment_status, transaction_status,
        payment_account_id, payment_account_label, payment_account_provider,
        payment_proof_s3_key, payment_approval_status,
        email_status, idempotency_key, request_hash, public_tracking_token,
        occurred_at, created_by
      ) VALUES (
        $1, $2, 'SALE', $3,
        $4, $5, $6, $7,
        $8::jsonb, NULL, $9,
        $10, $11, $12, $13, $14,
        $15, $16, $17,
        $18, $19, $20,
        $21, $22,
        $23::jsonb, $24, $25, $26,
        COALESCE($27::timestamptz, now()), $28
      ) RETURNING *`;

    const params = [
      ctx.businessId,
      branchId,
      referenceNo,
      customerId,
      customerName,
      customerEmail,
      customerPhone,
      JSON.stringify(snapshots),
      body.description ?? null,
      subtotal,
      discount,
      amount,
      costTotal,
      hasIncompleteCost,
      paymentMethod,
      paymentStatus,
      transactionStatus,
      paymentAccountId,
      paymentAccountLabel,
      paymentAccountProvider,
      paymentProofS3Key,
      paymentApprovalStatus,
      JSON.stringify(emailStatus),
      idempotencyKey || null,
      idempotencyKey ? requestHash : null,
      publicTrackingToken,
      occurredAt,
      ctx.userId,
    ];

    const { row, replayed } = await insertWithIdempotency(
      c, insertSql, params, ctx.businessId, idempotencyKey, requestHash
    );
    if (!replayed) {
      for (const u of stockUpdates) {
        await c.query(
          'UPDATE products SET current_stock = $3 WHERE business_id = $1 AND id = $2',
          [ctx.businessId, u.id, u.nextStock]
        );
      }
      await writeAudit(c, ctx, {
        action: 'order.created',
        entityType: 'business_transaction',
        entityId: row.id,
        after: row,
      });
    }
    return { transaction: row, replayed };
  });
}

async function lockTransaction(client, ctx, id, expectedType) {
  const params = [ctx.businessId, id];
  let sql = 'SELECT * FROM business_transactions WHERE business_id = $1 AND id = $2';
  if (expectedType) {
    params.push(expectedType);
    sql += ` AND type = $${params.length}`;
  }
  if (ctx.branchId) {
    params.push(ctx.branchId);
    sql += ` AND branch_id = $${params.length}`;
  }
  sql += ' FOR UPDATE';
  const row = (await client.query(sql, params)).rows[0];
  if (!row) throw notFound();
  return row;
}

async function completeOrder(ctx, id, body) {
  return withTenant(ctx, async (c) => {
    const before = await lockTransaction(c, ctx, id, 'SALE');
    if (before.transaction_status === 'CANCELLED') {
      throw conflict('Cancelled orders cannot be completed');
    }
    if (before.transaction_status === 'COMPLETED') {
      throw conflict('Order is already completed');
    }
    if (before.payment_approval_status === 'PENDING_APPROVAL' || before.payment_approval_status === 'REJECTED') {
      throw conflict('Order payment proof must be approved by the owner or focal person before completing');
    }
    const nextPaymentStatus = body.payment_status ?? before.payment_status;
    if (nextPaymentStatus === 'REFUNDED') {
      throw badRequest('Cannot mark an active order as REFUNDED without cancelling it');
    }
    const nextPaymentMethod = body.payment_method ?? before.payment_method;
    const after = (await c.query(
      `UPDATE business_transactions
          SET transaction_status = 'COMPLETED',
              payment_status = $3,
              payment_method = $4
        WHERE business_id = $1 AND id = $2
        RETURNING *`,
      [ctx.businessId, id, nextPaymentStatus, nextPaymentMethod]
    )).rows[0];

    await writeAudit(c, ctx, {
      action: 'order.completed',
      entityType: 'business_transaction',
      entityId: id,
      before,
      after,
    });
    return after;
  });
}

async function recordOrderPayment(ctx, id, body) {
  return withTenant(ctx, async (c) => {
    const before = await lockTransaction(c, ctx, id, 'SALE');
    if (before.payment_approval_status === 'PENDING_APPROVAL' || before.payment_approval_status === 'REJECTED') {
      throw conflict('Use the payment approval action to verify payment proof');
    }
    if (before.transaction_status === 'CANCELLED' && body.payment_status !== 'REFUNDED') {
      throw conflict('Cancelled orders can only be marked REFUNDED');
    }
    if (before.transaction_status !== 'CANCELLED' && body.payment_status === 'REFUNDED') {
      throw badRequest('Cancel the order before marking payment as REFUNDED');
    }
    const nextPaymentMethod = body.payment_method ?? before.payment_method;
    const after = (await c.query(
      `UPDATE business_transactions
          SET payment_status = $3,
              payment_method = $4
        WHERE business_id = $1 AND id = $2
        RETURNING *`,
      [ctx.businessId, id, body.payment_status, nextPaymentMethod]
    )).rows[0];

    await writeAudit(c, ctx, {
      action: 'order.payment_updated',
      entityType: 'business_transaction',
      entityId: id,
      before,
      after,
    });
    return after;
  });
}

async function cancelOrder(ctx, id, body) {
  return withTenant(ctx, async (c) => {
    const before = await lockTransaction(c, ctx, id, 'SALE');
    if (before.transaction_status === 'CANCELLED') {
      throw conflict('Order is already cancelled');
    }
    if (before.transaction_status === 'COMPLETED' && !['OWNER', 'MANAGER'].includes(ctx.role)) {
      throw forbidden('Only an owner or manager can cancel a completed order');
    }
    const nextPaymentStatus = body.payment_status ?? before.payment_status;
    if (!['UNPAID', 'PARTIAL', 'PAID', 'REFUNDED'].includes(nextPaymentStatus)) {
      throw badRequest('Invalid payment_status');
    }

    if (!before.stock_restored) {
      const trackedItems = (before.items || []).filter((item) => item.stock_tracked === true);
      if (trackedItems.length) {
        const sortedIds = [...new Set(trackedItems.map((i) => i.product_id))].sort();
        const productRows = (await c.query(
          `SELECT id, current_stock FROM products
            WHERE business_id = $1 AND id = ANY($2::uuid[])
            ORDER BY id
            FOR UPDATE`,
          [ctx.businessId, sortedIds]
        )).rows;
        const stockMap = new Map(productRows.map((p) => [p.id, p.current_stock]));
        for (const item of trackedItems) {
          const current = stockMap.get(item.product_id);
          if (current === undefined) continue;
          const restored = addQty(current, item.quantity);
          stockMap.set(item.product_id, restored);
          await c.query(
            'UPDATE products SET current_stock = $3 WHERE business_id = $1 AND id = $2',
            [ctx.businessId, item.product_id, restored]
          );
        }
      }
    }

    const after = (await c.query(
      `UPDATE business_transactions
          SET transaction_status = 'CANCELLED',
              payment_status = $3,
              stock_restored = true,
              cancelled_at = now(),
              cancelled_by = $4,
              cancellation_reason = $5
        WHERE business_id = $1 AND id = $2
        RETURNING *`,
      [ctx.businessId, id, nextPaymentStatus, ctx.userId, body.reason]
    )).rows[0];

    await writeAudit(c, ctx, {
      action: 'order.cancelled',
      entityType: 'business_transaction',
      entityId: id,
      before,
      after,
      reason: body.reason,
    });
    return after;
  });
}

async function assertPaymentApprover(c, ctx) {
  if (ctx.role === 'OWNER') return;
  const row = (await c.query(
    'SELECT preferences FROM business_settings WHERE business_id = $1',
    [ctx.businessId]
  )).rows[0];
  const focals = Array.isArray(row?.preferences?.payment_focal_user_ids)
    ? row.preferences.payment_focal_user_ids
    : [];
  if (!focals.includes(ctx.userId)) {
    throw forbidden('Only the business owner or a designated focal person can approve or reject wallet payments');
  }
}

async function approveOrderPayment(ctx, id, body = {}) {
  return withTenant(ctx, async (c) => {
    await assertPaymentApprover(c, ctx);
    const before = await lockTransaction(c, ctx, id, 'SALE');
    if (before.transaction_status === 'CANCELLED') {
      throw conflict('Cannot approve payment on a cancelled order');
    }
    if (!DIGITAL_WALLET_METHODS.includes(before.payment_method) || before.payment_approval_status === 'NOT_REQUIRED') {
      throw badRequest('This order does not use wallet or digital payment verification');
    }
    if (before.payment_approval_status === 'APPROVED') {
      throw conflict('Order payment is already approved');
    }
    if (!before.payment_proof_s3_key || !before.payment_account_id) {
      throw conflict('Order is missing a wallet account or payment screenshot');
    }

    const note = body.note || null;
    const after = (await c.query(
      `UPDATE business_transactions
          SET transaction_status = 'COMPLETED',
              payment_status = 'PAID',
              payment_approval_status = 'APPROVED',
              payment_approved_by = $3,
              payment_approved_at = now(),
              payment_approval_note = $4
        WHERE business_id = $1 AND id = $2
        RETURNING *`,
      [ctx.businessId, id, ctx.userId, note]
    )).rows[0];

    await writeAudit(c, ctx, {
      action: 'order.payment_approved',
      entityType: 'business_transaction',
      entityId: id,
      before,
      after,
      reason: note,
    });
    return after;
  });
}

async function rejectOrderPayment(ctx, id, body) {
  return withTenant(ctx, async (c) => {
    await assertPaymentApprover(c, ctx);
    const before = await lockTransaction(c, ctx, id, 'SALE');
    if (before.transaction_status === 'CANCELLED') {
      throw conflict('Cannot reject payment on a cancelled order');
    }
    if (before.payment_approval_status === 'APPROVED' || before.transaction_status === 'COMPLETED') {
      throw conflict('Cannot reject an already approved order payment');
    }
    if (before.payment_approval_status !== 'PENDING_APPROVAL') {
      throw conflict('Order is not currently awaiting payment approval');
    }

    const after = (await c.query(
      `UPDATE business_transactions
          SET transaction_status = 'PENDING',
              payment_status = 'UNPAID',
              payment_approval_status = 'REJECTED',
              payment_approved_by = $3,
              payment_approved_at = now(),
              payment_approval_note = $4
        WHERE business_id = $1 AND id = $2
        RETURNING *`,
      [ctx.businessId, id, ctx.userId, body.reason]
    )).rows[0];

    await writeAudit(c, ctx, {
      action: 'order.payment_rejected',
      entityType: 'business_transaction',
      entityId: id,
      before,
      after,
      reason: body.reason,
    });
    return after;
  });
}

async function resubmitOrderPayment(ctx, id, body) {
  assertTenantKey(ctx.businessId, body.payment_proof_s3_key, ['payment-proofs']);

  return withTenant(ctx, async (c) => {
    const before = await lockTransaction(c, ctx, id, 'SALE');
    if (before.transaction_status !== 'PENDING') {
      throw conflict('Only pending orders can resubmit payment proof');
    }
    if (!DIGITAL_WALLET_METHODS.includes(before.payment_method)) {
      throw badRequest('Only digital/wallet orders support payment proof resubmission');
    }
    if (before.payment_approval_status === 'APPROVED') {
      throw conflict('Order payment is already approved');
    }

    const prefsRow = (await c.query(
      'SELECT preferences FROM business_settings WHERE business_id = $1',
      [ctx.businessId]
    )).rows[0];
    const accounts = Array.isArray(prefsRow?.preferences?.payment_accounts)
      ? prefsRow.preferences.payment_accounts
      : [];
    const account = accounts.find((a) => a.id === body.payment_account_id);
    if (!account) {
      throw badRequest('Selected payment account does not exist for this business');
    }
    if (account.is_active === false) {
      throw badRequest('Selected payment account is inactive');
    }

    const after = (await c.query(
      `UPDATE business_transactions
          SET payment_account_id = $3,
              payment_account_label = $4,
              payment_account_provider = $5,
              payment_proof_s3_key = $6,
              payment_approval_status = 'PENDING_APPROVAL',
              payment_approved_by = NULL,
              payment_approved_at = NULL,
              payment_approval_note = NULL
        WHERE business_id = $1 AND id = $2
        RETURNING *`,
      [ctx.businessId, id, account.id, account.label, account.provider, body.payment_proof_s3_key]
    )).rows[0];

    await writeAudit(c, ctx, {
      action: 'order.payment_resubmitted',
      entityType: 'business_transaction',
      entityId: id,
      before,
      after,
    });
    return after;
  });
}

async function createExpense(ctx, body, idempotencyKey, config) {
  if (config?.operations?.idempotencyRequired && !idempotencyKey) {
    throw badRequest('Idempotency-Key header is required when recording expenses');
  }

  const occurredAt = validateOccurredAt(body.occurred_at, 24 * 60 * 60 * 1000);
  const amount = formatFixed(parseFixed(body.amount, MONEY_SCALE), MONEY_SCALE);
  if (compareFixed(amount, '0', MONEY_SCALE) <= 0) {
    throw badRequest('amount must be greater than zero');
  }
  if (body.receipt_s3_key) {
    assertTenantKey(ctx.businessId, body.receipt_s3_key, ['receipts']);
  }

  const requestHash = computeRequestHash('EXPENSE', body);

  return withTenant(ctx, async (c) => {
    const replay = await checkIdempotency(c, ctx.businessId, idempotencyKey, requestHash);
    if (replay) return { transaction: replay, replayed: true };

    const branchId = await resolveBranchId(c, ctx, body.branch_id, {
      requireExplicit: config?.operations?.defaultBranchRequired,
    });

    const referenceNo = generateReferenceNo('EXP', ctx.timezone);
    const paymentMethod = body.payment_method || 'CASH';
    const paymentStatus = body.payment_status || 'PAID';

    const insertSql = `
      INSERT INTO business_transactions (
        business_id, branch_id, type, reference_no,
        customer_id, customer_name, customer_email, customer_phone,
        items, category, description,
        subtotal, discount, amount, cost_total, has_incomplete_cost,
        payment_method, payment_status, transaction_status,
        email_status, idempotency_key, request_hash, public_tracking_token,
        receipt_s3_key, occurred_at, created_by
      ) VALUES (
        $1, $2, 'EXPENSE', $3,
        NULL, NULL, NULL, NULL,
        '[]'::jsonb, $4, $5,
        0, 0, $6, 0, false,
        $7, $8, 'RECORDED',
        NULL, $9, $10, NULL,
        $11, COALESCE($12::timestamptz, now()), $13
      ) RETURNING *`;

    const params = [
      ctx.businessId,
      branchId,
      referenceNo,
      body.category,
      body.description,
      amount,
      paymentMethod,
      paymentStatus,
      idempotencyKey || null,
      idempotencyKey ? requestHash : null,
      body.receipt_s3_key ?? null,
      occurredAt,
      ctx.userId,
    ];

    const { row, replayed } = await insertWithIdempotency(
      c, insertSql, params, ctx.businessId, idempotencyKey, requestHash
    );
    if (!replayed) {
      await writeAudit(c, ctx, {
        action: 'expense.created',
        entityType: 'business_transaction',
        entityId: row.id,
        after: row,
      });
    }
    return { transaction: row, replayed };
  });
}

async function markExpensePaid(ctx, id, body) {
  return withTenant(ctx, async (c) => {
    const before = await lockTransaction(c, ctx, id, 'EXPENSE');
    if (before.transaction_status === 'CANCELLED') {
      throw conflict('Cancelled expenses cannot be marked as paid');
    }
    if (before.payment_status === 'PAID') {
      throw conflict('Expense is already paid');
    }
    const nextPaymentMethod = body.payment_method ?? before.payment_method;
    const after = (await c.query(
      `UPDATE business_transactions
          SET payment_status = 'PAID',
              payment_method = $3
        WHERE business_id = $1 AND id = $2
        RETURNING *`,
      [ctx.businessId, id, nextPaymentMethod]
    )).rows[0];

    await writeAudit(c, ctx, {
      action: 'expense.paid',
      entityType: 'business_transaction',
      entityId: id,
      before,
      after,
    });
    return after;
  });
}

async function cancelExpense(ctx, id, body) {
  return withTenant(ctx, async (c) => {
    const before = await lockTransaction(c, ctx, id, 'EXPENSE');
    if (before.transaction_status === 'CANCELLED') {
      throw conflict('Expense is already cancelled');
    }
    const after = (await c.query(
      `UPDATE business_transactions
          SET transaction_status = 'CANCELLED',
              cancelled_at = now(),
              cancelled_by = $3,
              cancellation_reason = $4
        WHERE business_id = $1 AND id = $2
        RETURNING *`,
      [ctx.businessId, id, ctx.userId, body.reason]
    )).rows[0];

    await writeAudit(c, ctx, {
      action: 'expense.cancelled',
      entityType: 'business_transaction',
      entityId: id,
      before,
      after,
      reason: body.reason,
    });
    return after;
  });
}

async function listTransactions(ctx, { limit, offset, values: qv }, forcedType = null) {
  const canReadExpenses = ['OWNER', 'MANAGER'].includes(ctx.role);
  if (!forcedType && qv.type === 'EXPENSE' && !canReadExpenses) {
    throw forbidden('Only owners and managers can view expenses');
  }
  if (qv.branch_id && ctx.branchId && qv.branch_id !== ctx.branchId) {
    throw forbidden('You can only view records for your assigned branch');
  }
  if (qv.from && qv.to) {
    const fromCmp = DATE_ONLY.test(qv.from) ? Date.parse(`${qv.from}T00:00:00.000Z`) : Date.parse(qv.from);
    const toCmp = DATE_ONLY.test(qv.to) ? Date.parse(`${qv.to}T23:59:59.999Z`) : Date.parse(qv.to);
    if (fromCmp > toCmp) {
      throw badRequest('from date cannot be after to date');
    }
  }

  const params = [ctx.businessId];
  let where = 't.business_id = $1';

  const effectiveType = forcedType || qv.type || (!canReadExpenses ? 'SALE' : null);
  if (effectiveType) {
    params.push(effectiveType);
    where += ` AND t.type = $${params.length}`;
  }

  const branchFilter = ctx.branchId || qv.branch_id;
  if (branchFilter) {
    params.push(branchFilter);
    where += ` AND t.branch_id = $${params.length}`;
  }

  if (qv.status) {
    params.push(qv.status);
    where += ` AND t.transaction_status = $${params.length}`;
  }
  if (qv.payment_status) {
    params.push(qv.payment_status);
    where += ` AND t.payment_status = $${params.length}`;
  }
  if (qv.payment_approval_status) {
    params.push(qv.payment_approval_status);
    where += ` AND t.payment_approval_status = $${params.length}`;
  }
  if (qv.payment_account_id) {
    params.push(qv.payment_account_id);
    where += ` AND t.payment_account_id = $${params.length}`;
  }
  if (qv.category) {
    params.push(qv.category);
    where += ` AND t.category = $${params.length}`;
  }
  if (qv.customer_id) {
    params.push(qv.customer_id);
    where += ` AND t.customer_id = $${params.length}`;
  }

  const tz = ctx.timezone || 'Asia/Karachi';
  if (qv.from) {
    if (DATE_ONLY.test(qv.from)) {
      params.push(tz, qv.from);
      where += ` AND (t.occurred_at AT TIME ZONE $${params.length - 1})::date >= $${params.length}::date`;
    } else {
      params.push(qv.from);
      where += ` AND t.occurred_at >= $${params.length}::timestamptz`;
    }
  }
  if (qv.to) {
    if (DATE_ONLY.test(qv.to)) {
      params.push(tz, qv.to);
      where += ` AND (t.occurred_at AT TIME ZONE $${params.length - 1})::date <= $${params.length}::date`;
    } else {
      params.push(qv.to);
      where += ` AND t.occurred_at <= $${params.length}::timestamptz`;
    }
  }

  if (qv.q) {
    params.push(`%${likeEscape(qv.q)}%`);
    where += ` AND (t.reference_no ILIKE $${params.length} OR COALESCE(t.customer_name, '') ILIKE $${params.length} OR COALESCE(t.description, '') ILIKE $${params.length})`;
  }

  params.push(limit + 1, offset);
  const rows = await withTenant(ctx, async (c) => (await c.query(
    `SELECT t.*, b.name AS branch_name, u.full_name AS created_by_name,
            au.full_name AS payment_approved_by_name
       FROM business_transactions t
       JOIN business_branches b ON b.business_id = t.business_id AND b.id = t.branch_id
       JOIN app_users u ON u.id = t.created_by
       LEFT JOIN app_users au ON au.id = t.payment_approved_by
      WHERE ${where}
      ORDER BY t.occurred_at DESC, t.id
      LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  )).rows);

  return { data: rows.slice(0, limit), page: { limit, offset, hasMore: rows.length > limit } };
}

async function getTransactionById(ctx, id, forcedType = null) {
  const params = [ctx.businessId, id];
  let where = 't.business_id = $1 AND t.id = $2';
  if (forcedType) {
    params.push(forcedType);
    where += ` AND t.type = $${params.length}`;
  }
  if (ctx.branchId) {
    params.push(ctx.branchId);
    where += ` AND t.branch_id = $${params.length}`;
  }
  const row = await withTenant(ctx, async (c) => (await c.query(
    `SELECT t.*, b.name AS branch_name, u.full_name AS created_by_name,
            au.full_name AS payment_approved_by_name
       FROM business_transactions t
       JOIN business_branches b ON b.business_id = t.business_id AND b.id = t.branch_id
       JOIN app_users u ON u.id = t.created_by
       LEFT JOIN app_users au ON au.id = t.payment_approved_by
      WHERE ${where}`,
    params
  )).rows[0]);
  if (!row) throw notFound();
  if (row.type === 'EXPENSE' && !['OWNER', 'MANAGER'].includes(ctx.role)) {
    throw forbidden('Only owners and managers can view expenses');
  }
  return row;
}

module.exports = {
  createOrder,
  completeOrder,
  recordOrderPayment,
  cancelOrder,
  approveOrderPayment,
  rejectOrderPayment,
  resubmitOrderPayment,
  createExpense,
  markExpensePaid,
  cancelExpense,
  listTransactions,
  getTransactionById,
};
