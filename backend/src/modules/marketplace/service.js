const crypto = require('crypto');
const { withTenant, withUser } = require('../../platform/database');
const { writeAudit } = require('../../platform/audit');
const { badRequest, forbidden, notFound, conflict } = require('../../platform/http/errors');
const { assertTenantKey } = require('../../platform/storage/s3');
const {
  MONEY_SCALE, QTY_SCALE, parseFixed, formatFixed, sumMoney, subQty,
  compareFixed, mulQtyByPrice, significantDecimalPlaces,
} = require('../../platform/math/decimal');

const likeEscape = (s) => s.replace(/[\\%_]/g, (c) => '\\' + c);

async function findPublicBusiness(userId, slug) {
  return withUser(userId, async (c) => (await c.query(
    `SELECT b.id, b.slug, b.display_name, b.business_type, b.default_currency, b.created_at, s.preferences
       FROM businesses b JOIN business_settings s ON s.business_id = b.id
      WHERE lower(b.slug) = lower($1) AND b.status = 'ACTIVE'
        AND COALESCE(s.preferences->>'public_profile_enabled', 'false') = 'true'`,
    [slug]
  )).rows[0] || null);
}

async function listPublicBusinesses(ctx, query) {
  const params = [];
  let where = "b.status = 'ACTIVE' AND COALESCE(s.preferences->>'public_profile_enabled', 'false') = 'true'";
  if (query.q) {
    params.push('%' + likeEscape(query.q) + '%');
    const n = params.length;
    where += ' AND (b.display_name ILIKE $' + n +
      " OR COALESCE(s.preferences->>'public_description', '') ILIKE $" + n +
      " OR COALESCE(s.preferences->>'public_city', '') ILIKE $" + n + ')';
  }
  params.push(query.limit + 1, query.offset);
  const rows = await withUser(ctx.userId, async (c) => (await c.query(
    `SELECT b.id, b.slug, b.display_name, b.business_type, b.default_currency, b.created_at,
            s.preferences->>'public_description' AS public_description,
            s.preferences->>'public_city' AS public_city,
            s.preferences->>'public_website' AS public_website,
            s.preferences->>'logo_s3_key' AS logo_s3_key,
            (SELECT count(*)::int FROM products p WHERE p.business_id = b.id AND p.is_active = true) AS product_count
       FROM businesses b JOIN business_settings s ON s.business_id = b.id
      WHERE ${where} ORDER BY b.created_at DESC, b.display_name
      LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  )).rows);
  return { data: rows.slice(0, query.limit), page: { limit: query.limit, offset: query.offset, hasMore: rows.length > query.limit } };
}

async function getStoreProducts(ctx, businessId, query) {
  const params = [businessId];
  let where = 'p.business_id = $1 AND p.is_active = true';
  if (query.q) {
    params.push('%' + likeEscape(query.q) + '%');
    const n = params.length;
    where += ' AND (p.name ILIKE $' + n + ' OR p.sku ILIKE $' + n + " OR COALESCE(p.description, '') ILIKE $" + n + ')';
  }
  params.push(query.limit + 1, query.offset);
  const rows = await withTenant({ ...ctx, businessId }, async (c) => (await c.query(
    `SELECT p.id, p.sku, p.name, p.description, p.category_id, cat.name AS category_name,
            p.unit_id, u.code AS unit_code, u.name AS unit_name, u.decimal_places,
            p.track_inventory, p.current_stock, p.default_selling_price, p.image_s3_key, p.created_at
       FROM products p JOIN units_of_measure u ON u.business_id = p.business_id AND u.id = p.unit_id
       LEFT JOIN product_categories cat ON cat.business_id = p.business_id AND cat.id = p.category_id
      WHERE ${where} ORDER BY p.name, p.id
      LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  )).rows);
  return { data: rows.slice(0, query.limit), page: { limit: query.limit, offset: query.offset, hasMore: rows.length > query.limit } };
}

function businessDayStamp(timezone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone || 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
  return parts.replaceAll('-', '');
}

// Never return internal COGS, margin snapshots, proof object keys, public tracking
// tokens, idempotency hashes, or staff/audit identifiers to a buyer.
function customerOrderView(row, store = {}) {
  const items = (Array.isArray(row.items) ? row.items : []).map((item) => ({
    product_id: item.product_id,
    sku: item.sku,
    product_name: item.product_name,
    unit_code: item.unit_code,
    quantity: item.quantity,
    selling_price: item.selling_price,
    line_total: item.line_total,
  }));
  return {
    id: row.id,
    business_id: row.business_id,
    business_slug: store.slug || row.business_slug,
    business_name: store.display_name || row.business_name,
    default_currency: store.default_currency || row.default_currency,
    reference_no: row.reference_no,
    items,
    description: row.description,
    subtotal: row.subtotal,
    discount: row.discount,
    amount: row.amount,
    payment_method: row.payment_method,
    payment_status: row.payment_status,
    transaction_status: row.transaction_status,
    payment_account_id: row.payment_account_id,
    payment_account_label: row.payment_account_label,
    payment_account_provider: row.payment_account_provider,
    payment_approval_status: row.payment_approval_status,
    payment_approval_note: row.payment_approval_note,
    payment_approved_at: row.payment_approved_at,
    fulfillment_status: row.fulfillment_status || 'NOT_STARTED',
    fulfillment_tracking_no: row.fulfillment_tracking_no,
    fulfillment_note: row.fulfillment_note,
    fulfillment_updated_at: row.fulfillment_updated_at,
    occurred_at: row.occurred_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
    cancelled_at: row.cancelled_at,
    cancellation_reason: row.cancellation_reason,
  };
}

async function createMarketplaceOrder(ctx, business, body, idempotencyKey) {
  const businessId = business.id;
  const requestHash = crypto.createHash('sha256')
    .update(JSON.stringify({ businessId, buyer: ctx.userId, body })).digest('hex');

  return withTenant({ ...ctx, businessId, role: 'CUSTOMER', branchId: null }, async (c) => {
    if (idempotencyKey) {
      const existing = (await c.query(
        'SELECT * FROM business_transactions WHERE business_id = $1 AND customer_user_id = $2 AND idempotency_key = $3',
        [businessId, ctx.userId, idempotencyKey]
      )).rows[0];
      if (existing) {
        if (existing.request_hash !== requestHash) throw conflict('Idempotency-Key was already used with a different checkout');
        return { transaction: customerOrderView(existing, business), replayed: true };
      }
    }

    const store = (await c.query(
      `SELECT b.status, b.timezone, b.default_currency, s.preferences
         FROM businesses b JOIN business_settings s ON s.business_id = b.id
        WHERE b.id = $1 FOR SHARE OF b, s`,
      [businessId]
    )).rows[0];
    if (!store || store.status !== 'ACTIVE' || store.preferences?.public_profile_enabled !== true) {
      throw notFound('This store is not currently available');
    }

    const paymentAccounts = Array.isArray(store.preferences?.payment_accounts)
      ? store.preferences.payment_accounts.filter((a) => a && a.is_active !== false) : [];
    if (!paymentAccounts.length) {
      throw badRequest('This store has not configured a payment account yet. Please contact the store owner.');
    }
    const account = paymentAccounts.find((a) => a.id === body.payment_account_id);
    if (!account) throw badRequest('Select an active payment account configured by this store');
    const paymentMethod = account.provider === 'BANK_TRANSFER' || account.provider === 'RAAST'
      ? 'BANK_TRANSFER'
      : ['JAZZCASH', 'EASYPAISA', 'NAYAPAY', 'SADAPAY'].includes(account.provider)
        ? 'MOBILE_WALLET' : null;
    if (!paymentMethod) throw badRequest('The selected store account does not support marketplace checkout');
    assertTenantKey(businessId, body.payment_proof_s3_key, ['payment-proofs']);

    const buyer = (await c.query(
      "SELECT id, full_name, email FROM app_users WHERE id = $1 AND status = 'ACTIVE'",
      [ctx.userId]
    )).rows[0];
    if (!buyer) throw forbidden('Your customer account is not active');

    const branch = (await c.query(
      `SELECT id FROM business_branches WHERE business_id = $1 AND status = 'ACTIVE'
        ORDER BY is_primary DESC, created_at ASC LIMIT 1`,
      [businessId]
    )).rows[0];
    if (!branch) throw badRequest('This store has no active branch and cannot accept orders');

    const ids = body.items.map((item) => item.product_id);
    if (new Set(ids).size !== ids.length) throw badRequest('Combine duplicate products into a single line item');
    const sortedIds = [...ids].sort();
    const products = (await c.query(
      `SELECT p.id, p.sku, p.name, p.is_active, p.track_inventory, p.current_stock,
              p.default_selling_price, p.default_cost_price, u.code AS unit_code, u.decimal_places
         FROM products p JOIN units_of_measure u ON u.business_id = p.business_id AND u.id = p.unit_id
        WHERE p.business_id = $1 AND p.id = ANY($2::uuid[])
        ORDER BY p.id FOR UPDATE OF p`,
      [businessId, sortedIds]
    )).rows;
    const productMap = new Map(products.map((p) => [p.id, p]));
    if (productMap.size !== ids.length) throw badRequest('One or more products are not available in this store');

    const snapshots = [], totals = [], costTotals = [], stockUpdates = [];
    let hasIncompleteCost = false;
    for (const item of body.items) {
      const p = productMap.get(item.product_id);
      if (!p || !p.is_active) throw badRequest('One or more selected products are no longer available');
      if (significantDecimalPlaces(item.quantity) > p.decimal_places) {
        throw badRequest('Quantity for ' + p.name + ' (' + p.unit_code + ') allows at most ' + p.decimal_places + ' decimal place(s)');
      }
      const quantity = formatFixed(parseFixed(item.quantity, QTY_SCALE), QTY_SCALE);
      if (p.track_inventory) {
        const nextStock = subQty(p.current_stock, quantity);
        if (compareFixed(nextStock, '0', QTY_SCALE) < 0) {
          throw conflict('Insufficient stock for ' + p.name + ': available ' + p.current_stock + ', requested ' + quantity);
        }
        stockUpdates.push({ id: p.id, nextStock });
      }
      const sellingPrice = formatFixed(parseFixed(p.default_selling_price, MONEY_SCALE), MONEY_SCALE);
      const lineTotal = mulQtyByPrice(quantity, sellingPrice);
      totals.push(lineTotal);
      const hasCost = p.default_cost_price !== null;
      const costPrice = hasCost ? formatFixed(parseFixed(p.default_cost_price, MONEY_SCALE), MONEY_SCALE) : null;
      const lineCost = hasCost ? mulQtyByPrice(quantity, costPrice) : null;
      if (hasCost) costTotals.push(lineCost);
      else hasIncompleteCost = true;
      snapshots.push({
        product_id: p.id, sku: p.sku, product_name: p.name, unit_code: p.unit_code,
        quantity, stock_tracked: Boolean(p.track_inventory), selling_price: sellingPrice,
        catalog_selling_price: p.default_selling_price, cost_price: costPrice,
        has_cost_price: hasCost, line_total: lineTotal, line_cost_total: lineCost,
      });
    }

    const subtotal = sumMoney(totals);
    if (compareFixed(subtotal, '0', MONEY_SCALE) <= 0) throw badRequest('The checkout total must be greater than zero');
    const costTotal = sumMoney(costTotals);
    const referenceNo = 'SAL-' + businessDayStamp(store.timezone) + '-' + crypto.randomBytes(4).toString('hex').toUpperCase();
    const trackingToken = crypto.randomBytes(24).toString('base64url');
    const emailStatus = { owner_sent: false, customer_sent: false, queue_state: 'PENDING' };

    const row = (await c.query(
      `INSERT INTO business_transactions (
         business_id, branch_id, type, reference_no,
         customer_id, customer_user_id, customer_name, customer_email, customer_phone,
         items, category, description, subtotal, discount, amount, cost_total, has_incomplete_cost,
         payment_method, payment_status, transaction_status,
         payment_account_id, payment_account_label, payment_account_provider,
         payment_proof_s3_key, payment_approval_status, email_status,
         idempotency_key, request_hash, public_tracking_token, occurred_at, created_by
       ) VALUES (
         $1, $2, 'SALE', $3, NULL, $4, $5, $6, NULL,
         $7::jsonb, NULL, $8, $9, 0, $9, $10, $11,
         $12, 'UNPAID', 'PENDING', $13, $14, $15, $16, 'PENDING_APPROVAL',
         $17::jsonb, $18, $19, $20, now(), $4
       ) RETURNING *`,
      [
        businessId, branch.id, referenceNo, ctx.userId, buyer.full_name, buyer.email,
        JSON.stringify(snapshots), body.description || null, subtotal, costTotal, hasIncompleteCost,
        paymentMethod, account.id, account.label, account.provider, body.payment_proof_s3_key,
        JSON.stringify(emailStatus), idempotencyKey || null, idempotencyKey ? requestHash : null, trackingToken,
      ]
    )).rows[0];

    for (const update of stockUpdates) {
      await c.query('UPDATE products SET current_stock = $3 WHERE business_id = $1 AND id = $2', [businessId, update.id, update.nextStock]);
    }
    await writeAudit(c, { ...ctx, businessId }, {
      action: 'marketplace.order_created', entityType: 'business_transaction', entityId: row.id, after: row,
    });
    return { transaction: customerOrderView(row, business), replayed: false };
  });
}

async function listCustomerOrders(ctx, { limit, offset }) {
  const rows = await withUser(ctx.userId, async (c) => (await c.query(
    `SELECT t.*, b.slug AS business_slug, b.display_name AS business_name, b.default_currency
       FROM business_transactions t JOIN businesses b ON b.id = t.business_id
      WHERE t.customer_user_id = $1 AND t.type = 'SALE'
      ORDER BY t.created_at DESC, t.id LIMIT $2 OFFSET $3`,
    [ctx.userId, limit + 1, offset]
  )).rows);
  return { data: rows.slice(0, limit).map((row) => customerOrderView(row)), page: { limit, offset, hasMore: rows.length > limit } };
}

async function getCustomerOrder(ctx, orderId) {
  const row = await withUser(ctx.userId, async (c) => (await c.query(
    `SELECT t.*, b.slug AS business_slug, b.display_name AS business_name, b.default_currency
       FROM business_transactions t JOIN businesses b ON b.id = t.business_id
      WHERE t.id = $1 AND t.customer_user_id = $2 AND t.type = 'SALE'`,
    [orderId, ctx.userId]
  )).rows[0]);
  if (!row) throw notFound('Order not found');
  return customerOrderView(row);
}

async function listProductReviews(ctx, businessId, productId) {
  return withTenant({ ...ctx, businessId }, async (c) => {
    const product = (await c.query(
      'SELECT id FROM products WHERE business_id = $1 AND id = $2 AND is_active = true',
      [businessId, productId]
    )).rows[0];
    if (!product) throw notFound('Product not found');
    return (await c.query(
      `SELECT r.id, r.rating, r.review_text, r.created_at, 'Verified buyer'::text AS reviewer_name
         FROM product_reviews r
        WHERE r.business_id = $1 AND r.product_id = $2 ORDER BY r.created_at DESC, r.id LIMIT 100`,
      [businessId, productId]
    )).rows;
  });
}

async function createProductReview(ctx, businessId, orderId, body) {
  return withTenant({ ...ctx, businessId }, async (c) => {
    const order = (await c.query(
      `SELECT id, items, transaction_status, payment_status
         FROM business_transactions
        WHERE business_id = $1 AND id = $2 AND type = 'SALE' AND customer_user_id = $3`,
      [businessId, orderId, ctx.userId]
    )).rows[0];
    if (!order) throw notFound('Purchased order not found');
    if (order.transaction_status !== 'COMPLETED' || order.payment_status !== 'PAID') {
      throw forbidden('You can review products after the order has been completed and paid');
    }
    if (!(order.items || []).some((item) => item.product_id === body.product_id)) {
      throw forbidden('You can only review a product included in this order');
    }
    const product = (await c.query(
      'SELECT id FROM products WHERE business_id = $1 AND id = $2',
      [businessId, body.product_id]
    )).rows[0];
    if (!product) throw notFound('Product not found');
    const review = (await c.query(
      `INSERT INTO product_reviews (business_id, product_id, transaction_id, customer_user_id, rating, review_text)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, business_id, product_id, transaction_id, customer_user_id, rating, review_text, created_at`,
      [businessId, body.product_id, orderId, ctx.userId, body.rating, body.review_text]
    )).rows[0];
    await writeAudit(c, { ...ctx, businessId }, {
      action: 'product.review_created', entityType: 'product_review', entityId: review.id, after: review,
    });
    return review;
  });
}

module.exports = {
  findPublicBusiness, listPublicBusinesses, getStoreProducts, createMarketplaceOrder,
  listCustomerOrders, getCustomerOrder, listProductReviews, createProductReview,
};
