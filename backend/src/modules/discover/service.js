const crypto = require('crypto');
const { withTransaction, withTenant } = require('../../platform/database');
const { writeAudit } = require('../../platform/audit');
const { badRequest, forbidden, notFound, conflict } = require('../../platform/http/errors');
const {
  MONEY_SCALE, QTY_SCALE, parseFixed, formatFixed, sumMoney,
  addQty, subQty, compareFixed, mulQtyByPrice, significantDecimalPlaces,
} = require('../../platform/math/decimal');

const PAYMENT_METHODS = ['CASH', 'CARD', 'BANK_TRANSFER', 'MOBILE_WALLET', 'CREDIT', 'OTHER'];
const likeEscape = (value) => String(value).replace(/[\\%_]/g, (c) => '\\' + c);

async function setTenant(client, businessId, userId) {
  await client.query(
    "SELECT set_config('app.business_id', $1, true), set_config('app.user_id', $2, true)",
    [businessId, userId]
  );
}

function dayStamp(timezone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone || 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  return parts.replaceAll('-', '');
}

function reference(prefix, timezone) {
  return prefix + '-' + dayStamp(timezone) + '-' + crypto.randomBytes(4).toString('hex').toUpperCase();
}

function hashRequest(value) {
  return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

async function publicBusiness(client, businessId) {
  return (await client.query(
    "SELECT b.id, b.slug, b.display_name, b.business_type, b.default_currency, b.timezone, " +
    "s.preferences->>'public_description' AS public_description, " +
    "s.preferences->>'public_city' AS public_city, " +
    "s.preferences->>'public_website' AS public_website " +
    "FROM businesses b JOIN business_settings s ON s.business_id = b.id " +
    "WHERE b.id = $1 AND b.status = 'ACTIVE' " +
    "AND COALESCE(s.preferences->>'public_profile_enabled', 'false') = 'true'",
    [businessId]
  )).rows[0] || null;
}

async function listBusinesses(ctx, { q = '', business_type = null, limit = 24, offset = 0 }) {
  const params = [
    ctx.businessId,
    business_type,
    q ? '%' + likeEscape(q) + '%' : null,
    limit + 1,
    offset,
  ];
  const rows = await withTenant(ctx, async (c) => (await c.query(
    "SELECT b.id, b.slug, b.display_name, b.business_type, b.default_currency, b.created_at, " +
    "s.preferences->>'public_description' AS public_description, " +
    "s.preferences->>'public_city' AS public_city, " +
    "s.preferences->>'public_website' AS public_website, " +
    "(SELECT count(*)::int FROM products p WHERE p.business_id = b.id AND p.is_active = true) AS product_count, " +
    "owner.user_id AS owner_user_id, owner.full_name AS owner_name " +
    "FROM businesses b JOIN business_settings s ON s.business_id = b.id " +
    "LEFT JOIN LATERAL (SELECT m.user_id, u.full_name FROM business_memberships m " +
    "JOIN app_users u ON u.id = m.user_id WHERE m.business_id = b.id " +
    "AND m.role_code = 'OWNER' AND m.status = 'ACTIVE' ORDER BY m.created_at, m.id LIMIT 1) owner ON true " +
    "WHERE b.id <> $1 AND b.status = 'ACTIVE' " +
    "AND COALESCE(s.preferences->>'public_profile_enabled', 'false') = 'true' " +
    "AND ($2::varchar IS NULL OR b.business_type = $2) " +
    "AND ($3::varchar IS NULL OR b.display_name ILIKE $3 " +
    "OR COALESCE(s.preferences->>'public_description', '') ILIKE $3 " +
    "OR COALESCE(s.preferences->>'public_city', '') ILIKE $3 " +
    "OR COALESCE(owner.full_name, '') ILIKE $3) " +
    "ORDER BY b.display_name, b.created_at DESC LIMIT $4 OFFSET $5",
    params
  )).rows);
  return {
    data: rows.slice(0, limit),
    page: { limit, offset, hasMore: rows.length > limit },
  };
}

async function listBusinessProducts(ctx, businessId, { q = '', limit = 36, offset = 0 }) {
  return withTenant({ ...ctx, businessId }, async (c) => {
    const store = await publicBusiness(c, businessId);
    if (!store) throw notFound('Business is not available in Discover');
    const params = [businessId, q ? '%' + likeEscape(q) + '%' : null, limit + 1, offset];
    const rows = (await c.query(
      "SELECT p.id, p.sku, p.name, p.description, p.track_inventory, p.current_stock, " +
      "p.default_selling_price, u.code AS unit_code, u.name AS unit_name, u.decimal_places " +
      "FROM products p JOIN units_of_measure u ON u.business_id = p.business_id AND u.id = p.unit_id " +
      "WHERE p.business_id = $1 AND p.is_active = true " +
      "AND ($2::varchar IS NULL OR p.name ILIKE $2 OR p.sku ILIKE $2 OR COALESCE(p.description, '') ILIKE $2) " +
      "ORDER BY p.name, p.id LIMIT $3 OFFSET $4",
      params
    )).rows;
    return {
      business: {
        id: store.id,
        slug: store.slug,
        display_name: store.display_name,
        business_type: store.business_type,
        default_currency: store.default_currency,
        public_description: store.public_description,
        public_city: store.public_city,
      },
      data: rows,
      page: { limit, offset, hasMore: rows.length > limit },
    };
  });
}

async function receiveBuyerProduct(client, buyerId, seller, product, quantity) {
  const matched = (await client.query(
    "SELECT p.id, p.current_stock, p.track_inventory, u.decimal_places " +
    "FROM products p JOIN units_of_measure u ON u.business_id = p.business_id AND u.id = p.unit_id " +
    "WHERE p.business_id = $1 AND p.is_active = true " +
    "AND lower(p.name) = lower($2) AND upper(u.code) = upper($3) " +
    "ORDER BY p.created_at, p.id LIMIT 1 FOR UPDATE OF p",
    [buyerId, product.name, product.unit_code]
  )).rows[0];

  if (matched) {
    if (significantDecimalPlaces(quantity) > matched.decimal_places) {
      throw badRequest('Your matching product unit does not support this quantity precision');
    }
    const nextStock = addQty(matched.current_stock, quantity);
    await client.query(
      'UPDATE products SET current_stock = $3, track_inventory = true, default_cost_price = $4 WHERE business_id = $1 AND id = $2',
      [buyerId, matched.id, nextStock, product.default_selling_price]
    );
    return {
      product_id: matched.id,
      product_name: product.name,
      quantity,
      unit_code: product.unit_code,
    };
  }

  let unit = (await client.query(
    'SELECT id, decimal_places FROM units_of_measure WHERE business_id = $1 AND upper(code) = upper($2) LIMIT 1',
    [buyerId, product.unit_code]
  )).rows[0];
  if (!unit) {
    const created = await client.query(
      'INSERT INTO units_of_measure (business_id, code, name, decimal_places, is_active) VALUES ($1, $2, $3, $4, true) ON CONFLICT (business_id, code) DO NOTHING RETURNING id, decimal_places',
      [buyerId, product.unit_code, product.unit_name || product.unit_code, product.decimal_places]
    );
    unit = created.rows[0] || (await client.query(
      'SELECT id, decimal_places FROM units_of_measure WHERE business_id = $1 AND upper(code) = upper($2) LIMIT 1',
      [buyerId, product.unit_code]
    )).rows[0];
  }
  if (!unit) throw conflict('Could not prepare a matching unit in your product catalog');
  if (significantDecimalPlaces(quantity) > unit.decimal_places) {
    throw badRequest('Your matching unit does not support this quantity precision');
  }

  const vendorTag = String(seller.slug || 'BUSINESS').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12) || 'BUSINESS';
  const itemTag = String(product.sku || 'ITEM').toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 20) || 'ITEM';
  const sku = ('B2B-' + vendorTag + '-' + itemTag + '-' + crypto.randomBytes(3).toString('hex')).slice(0, 64);
  const createdProduct = (await client.query(
    'INSERT INTO products (business_id, unit_id, sku, name, description, track_inventory, default_selling_price, default_cost_price, current_stock, low_stock_threshold, reorder_quantity, is_active) ' +
    'VALUES ($1, $2, $3, $4, $5, true, $6, $6, $7, 0, 0, true) RETURNING id',
    [
      buyerId, unit.id, sku, product.name, product.description || null,
      product.default_selling_price, quantity,
    ]
  )).rows[0];
  return {
    product_id: createdProduct.id,
    product_name: product.name,
    quantity,
    unit_code: product.unit_code,
  };
}

async function purchaseStock(ctx, body, idempotencyKey) {
  const payloadHash = hashRequest({
    seller_business_id: body.seller_business_id,
    items: body.items,
    payment_method: body.payment_method,
    payment_status: body.payment_status,
    branch_id: body.branch_id || null,
  });

  return withTransaction(async (c) => {
    await setTenant(c, ctx.businessId, ctx.userId);
    const buyer = (await c.query(
      'SELECT id, slug, display_name, default_currency, timezone FROM businesses WHERE id = $1 AND status = $2',
      [ctx.businessId, 'ACTIVE']
    )).rows[0];
    if (!buyer) throw forbidden('Your business is not active');

    await c.query('SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))', [ctx.businessId, idempotencyKey]);
    const existing = (await c.query(
      "SELECT * FROM business_transactions WHERE business_id = $1 AND type = 'EXPENSE' " +
      "AND source_channel = 'B2B_PURCHASE' AND idempotency_key = $2",
      [ctx.businessId, idempotencyKey]
    )).rows[0];
    if (existing) {
      if (existing.request_hash !== payloadHash) {
        throw conflict('Idempotency-Key was already used with a different purchase');
      }
      return { transaction: existing, replayed: true };
    }

    if (body.seller_business_id === ctx.businessId) {
      throw badRequest('You cannot buy stock from your own business');
    }

    await setTenant(c, body.seller_business_id, ctx.userId);
    const seller = await publicBusiness(c, body.seller_business_id);
    if (!seller) throw notFound('Seller is not publicly listed or is unavailable');
    if (seller.default_currency !== buyer.default_currency) {
      throw badRequest('These businesses use different currencies. Currency conversion is required before purchase.');
    }

    const sellerOwner = (await c.query(
      "SELECT user_id FROM business_memberships WHERE business_id = $1 " +
      "AND role_code = 'OWNER' AND status = 'ACTIVE' ORDER BY created_at, id LIMIT 1",
      [seller.id]
    )).rows[0];
    if (!sellerOwner) throw conflict('The seller has no active owner account');

    const lockIds = [buyer.id, seller.id].sort();
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))', lockIds);
    const orderedItems = [...body.items].sort((a, b) => a.product_id.localeCompare(b.product_id));
    const productIds = orderedItems.map((item) => item.product_id);
    if (new Set(productIds).size !== productIds.length) {
      throw badRequest('Combine duplicate products into one line item');
    }
    const products = (await c.query(
      'SELECT p.id, p.sku, p.name, p.description, p.track_inventory, p.current_stock, p.default_selling_price, p.default_cost_price, ' +
      'u.code AS unit_code, u.name AS unit_name, u.decimal_places ' +
      'FROM products p JOIN units_of_measure u ON u.business_id = p.business_id AND u.id = p.unit_id ' +
      'WHERE p.business_id = $1 AND p.id = ANY($2::uuid[]) AND p.is_active = true ' +
      'ORDER BY p.id FOR UPDATE OF p',
      [seller.id, [...productIds].sort()]
    )).rows;
    const productMap = new Map(products.map((product) => [product.id, product]));
    if (productMap.size !== productIds.length) {
      throw badRequest('One or more selected products are unavailable');
    }

    const sellerBranch = (await c.query(
      "SELECT id FROM business_branches WHERE business_id = $1 AND status = 'ACTIVE' " +
      'ORDER BY is_primary DESC, created_at LIMIT 1',
      [seller.id]
    )).rows[0];
    if (!sellerBranch) throw conflict('Seller has no active branch for stock transactions');

    const snapshots = [];
    const totals = [];
    const costTotals = [];
    const stockUpdates = [];
    let hasIncompleteCost = false;
    for (const item of orderedItems) {
      const product = productMap.get(item.product_id);
      if (!product.track_inventory) throw badRequest(product.name + ' does not track inventory');
      if (significantDecimalPlaces(item.quantity) > product.decimal_places) {
        throw badRequest('Quantity for ' + product.name + ' supports at most ' + product.decimal_places + ' decimal places');
      }
      const quantity = formatFixed(parseFixed(item.quantity, QTY_SCALE), QTY_SCALE);
      const nextStock = subQty(product.current_stock, quantity);
      if (compareFixed(nextStock, '0', QTY_SCALE) < 0) {
        throw conflict('Insufficient stock for ' + product.name + ': available ' + product.current_stock + ', requested ' + quantity);
      }
      const price = formatFixed(parseFixed(product.default_selling_price, MONEY_SCALE), MONEY_SCALE);
      if (compareFixed(price, '0', MONEY_SCALE) <= 0) {
        throw badRequest(product.name + ' has no valid selling price');
      }
      const lineTotal = mulQtyByPrice(quantity, price);
      totals.push(lineTotal);
      const hasCost = product.default_cost_price !== null;
      const costPrice = hasCost ? formatFixed(parseFixed(product.default_cost_price, MONEY_SCALE), MONEY_SCALE) : null;
      const lineCost = hasCost ? mulQtyByPrice(quantity, costPrice) : null;
      if (hasCost) costTotals.push(lineCost);
      else hasIncompleteCost = true;
      snapshots.push({
        product_id: product.id,
        sku: product.sku,
        product_name: product.name,
        unit_code: product.unit_code,
        quantity,
        stock_tracked: true,
        selling_price: price,
        catalog_selling_price: product.default_selling_price,
        cost_price: costPrice,
        has_cost_price: hasCost,
        line_total: lineTotal,
        line_cost_total: lineCost,
      });
      stockUpdates.push({ id: product.id, nextStock });
    }

    const amount = sumMoney(totals);
    const costTotal = sumMoney(costTotals);
    if (compareFixed(amount, '0', MONEY_SCALE) <= 0) throw badRequest('Purchase total must be greater than zero');
    const sellerId = seller.id;
    const buyerId = buyer.id;
    const sellerTransactionId = crypto.randomUUID();
    const buyerTransactionId = crypto.randomUUID();
    const sellerRef = reference('SAL', seller.timezone);
    const buyerRef = reference('EXP', buyer.timezone);
    const description = ('Stock purchase from ' + seller.display_name + ': ' +
      snapshots.map((item) => item.product_name).join(', ')).slice(0, 1000);

    await setTenant(c, buyerId, ctx.userId);
    let buyerBranchId = body.branch_id || ctx.branchId || null;
    if (buyerBranchId) {
      const branch = (await c.query(
        "SELECT id FROM business_branches WHERE business_id = $1 AND id = $2 AND status = 'ACTIVE'",
        [buyerId, buyerBranchId]
      )).rows[0];
      if (!branch) throw badRequest('Receiving branch is not active in your business');
    } else {
      buyerBranchId = (await c.query(
        "SELECT id FROM business_branches WHERE business_id = $1 AND status = 'ACTIVE' " +
        'ORDER BY is_primary DESC, created_at LIMIT 1',
        [buyerId]
      )).rows[0]?.id;
    }
    if (!buyerBranchId) throw conflict('Your business has no active branch for stock receiving');

    const inventoryReceipt = [];
    for (const item of orderedItems) {
      const product = productMap.get(item.product_id);
      const quantity = formatFixed(parseFixed(item.quantity, QTY_SCALE), QTY_SCALE);
      const received = await receiveBuyerProduct(c, buyerId, seller, product, quantity);
      inventoryReceipt.push(received);
    }

    await setTenant(c, sellerId, ctx.userId);
    for (const update of stockUpdates) {
      await c.query(
        'UPDATE products SET current_stock = $3 WHERE business_id = $1 AND id = $2',
        [sellerId, update.id, update.nextStock]
      );
    }

    const paymentStatus = body.payment_status;
    const sellerSale = (await c.query(
      "INSERT INTO business_transactions (" +
      "id, business_id, branch_id, type, reference_no, customer_name, items, category, description, " +
      "subtotal, discount, amount, cost_total, has_incomplete_cost, payment_method, payment_status, " +
      "transaction_status, occurred_at, created_by, source_channel, counterparty_business_id, counterparty_transaction_id" +
      ") VALUES ($1, $2, $3, 'SALE', $4, $5, $6::jsonb, NULL, $7, $8, 0, $8, $9, $10, $11, $12, $13, now(), $14, 'B2B_SALE', $15, $16) RETURNING *",
      [
        sellerTransactionId, sellerId, sellerBranch.id, sellerRef, buyer.display_name,
        JSON.stringify(snapshots), 'B2B stock sale to ' + buyer.display_name,
        amount, costTotal, hasIncompleteCost, body.payment_method, paymentStatus,
        paymentStatus === 'PAID' ? 'COMPLETED' : 'PENDING',
        ctx.userId, buyerId, buyerTransactionId,
      ]
    )).rows[0];

    await setTenant(c, buyerId, ctx.userId);
    const buyerExpense = (await c.query(
      "INSERT INTO business_transactions (" +
      "id, business_id, branch_id, type, reference_no, items, category, description, subtotal, discount, " +
      "amount, cost_total, has_incomplete_cost, payment_method, payment_status, transaction_status, " +
      "idempotency_key, request_hash, occurred_at, created_by, source_channel, counterparty_business_id, " +
      "counterparty_transaction_id, inventory_receipt" +
      ") VALUES ($1, $2, $3, 'EXPENSE', $4, '[]'::jsonb, 'SUPPLIES', $5, 0, 0, $6, 0, false, $7, $8, " +
      "'RECORDED', $9, $10, now(), $11, 'B2B_PURCHASE', $12, $13, $14::jsonb) RETURNING *",
      [
        buyerTransactionId, buyerId, buyerBranchId, buyerRef, description, amount,
        body.payment_method, paymentStatus, idempotencyKey, payloadHash, ctx.userId,
        sellerId, sellerTransactionId, JSON.stringify(inventoryReceipt),
      ]
    )).rows[0];

    await writeAudit(c, { ...ctx, businessId: sellerId }, {
      action: 'b2b.sale_created',
      entityType: 'business_transaction',
      entityId: sellerSale.id,
      after: sellerSale,
      reason: 'B2B stock sale to ' + buyer.display_name,
    });
    await writeAudit(c, { ...ctx, businessId: buyerId }, {
      action: 'b2b.purchase_recorded',
      entityType: 'business_transaction',
      entityId: buyerExpense.id,
      after: buyerExpense,
      reason: 'Stock purchased from ' + seller.display_name,
    });

    return {
      transaction: buyerExpense,
      seller_transaction: {
        id: sellerSale.id,
        reference_no: sellerSale.reference_no,
        transaction_status: sellerSale.transaction_status,
      },
      seller: { id: seller.id, display_name: seller.display_name },
      replayed: false,
    };
  });
}

async function listPurchases(ctx, { limit = 25, offset = 0 }) {
  const rows = await withTenant(ctx, async (c) => (await c.query(
    "SELECT t.id, t.reference_no, t.description, t.amount, t.payment_method, t.payment_status, " +
    "t.transaction_status, t.occurred_at, t.created_at, t.counterparty_business_id AS seller_business_id, " +
    "t.counterparty_transaction_id AS seller_transaction_id, b.display_name AS seller_name, " +
    "b.default_currency, t.inventory_receipt FROM business_transactions t " +
    "JOIN businesses b ON b.id = t.counterparty_business_id " +
    "WHERE t.business_id = $1 AND t.type = 'EXPENSE' AND t.source_channel = 'B2B_PURCHASE' " +
    'ORDER BY t.created_at DESC, t.id LIMIT $2 OFFSET $3',
    [ctx.businessId, limit + 1, offset]
  )).rows);
  return {
    data: rows.slice(0, limit),
    page: { limit, offset, hasMore: rows.length > limit },
  };
}

async function getB2BPair(client, ctx, transactionId, side) {
  const isBuyer = side === 'BUYER';
  const currentType = isBuyer ? 'EXPENSE' : 'SALE';
  const currentChannel = isBuyer ? 'B2B_PURCHASE' : 'B2B_SALE';
  const current = (await client.query(
    'SELECT * FROM business_transactions WHERE business_id = $1 AND id = $2 AND type = $3 AND source_channel = $4',
    [ctx.businessId, transactionId, currentType, currentChannel]
  )).rows[0];
  if (!current) throw notFound('B2B transaction not found');
  const buyerBusinessId = isBuyer ? ctx.businessId : current.counterparty_business_id;
  const buyerTransactionId = isBuyer ? current.id : current.counterparty_transaction_id;
  const sellerBusinessId = isBuyer ? current.counterparty_business_id : ctx.businessId;
  const sellerTransactionId = isBuyer ? current.counterparty_transaction_id : current.id;
  if (!buyerBusinessId || !buyerTransactionId || !sellerBusinessId || !sellerTransactionId) {
    throw conflict('B2B transaction link is incomplete');
  }
  await setTenant(client, buyerBusinessId, ctx.userId);
  const expense = (await client.query(
    "SELECT * FROM business_transactions WHERE business_id = $1 AND id = $2 AND type = 'EXPENSE' " +
    "AND source_channel = 'B2B_PURCHASE' FOR UPDATE",
    [buyerBusinessId, buyerTransactionId]
  )).rows[0];
  await setTenant(client, sellerBusinessId, ctx.userId);
  const sale = (await client.query(
    "SELECT * FROM business_transactions WHERE business_id = $1 AND id = $2 AND type = 'SALE' " +
    "AND source_channel = 'B2B_SALE' FOR UPDATE",
    [sellerBusinessId, sellerTransactionId]
  )).rows[0];
  if (!expense || !sale) throw notFound('Linked B2B transaction not found');
  if (sale.counterparty_business_id !== buyerBusinessId || expense.counterparty_business_id !== sellerBusinessId) {
    throw conflict('B2B transaction links do not match');
  }
  return { expense, sale, buyerBusinessId, sellerBusinessId };
}

async function cancelB2B(ctx, transactionId, side, reason) {
  if (!['BUYER', 'SELLER'].includes(side)) throw badRequest('Invalid B2B cancellation side');
  return withTransaction(async (c) => {
    await setTenant(c, ctx.businessId, ctx.userId);
    const pair = await getB2BPair(c, ctx, transactionId, side);
    const expense = pair.expense;
    const sale = pair.sale;
    if (sale.transaction_status !== 'PENDING' || sale.payment_status !== 'UNPAID' ||
        expense.transaction_status !== 'RECORDED' || expense.payment_status !== 'UNPAID') {
      throw conflict('Only unpaid, pending B2B purchases can be cancelled');
    }

    const sellerItems = (Array.isArray(sale.items) ? sale.items : []).filter((item) => item.stock_tracked);
    const sellerIds = [...new Set(sellerItems.map((item) => item.product_id))].sort();
    const sellerProducts = sellerIds.length ? (await c.query(
      'SELECT id, current_stock FROM products WHERE business_id = $1 AND id = ANY($2::uuid[]) ORDER BY id FOR UPDATE',
      [pair.sellerBusinessId, sellerIds]
    )).rows : [];
    const sellerStock = new Map(sellerProducts.map((item) => [item.id, item.current_stock]));
    if (sellerStock.size !== sellerIds.length) throw conflict('A seller product was removed; stock cannot be restored safely');
    for (const item of sellerItems) {
      sellerStock.set(item.product_id, addQty(sellerStock.get(item.product_id), item.quantity));
    }
    for (const [id, stock] of sellerStock.entries()) {
      await c.query('UPDATE products SET current_stock = $3 WHERE business_id = $1 AND id = $2', [pair.sellerBusinessId, id, stock]);
    }

    await setTenant(c, pair.buyerBusinessId, ctx.userId);
    const receipt = Array.isArray(expense.inventory_receipt) ? expense.inventory_receipt : [];
    const buyerIds = [...new Set(receipt.map((item) => item.product_id))].sort();
    const buyerProducts = buyerIds.length ? (await c.query(
      'SELECT id, current_stock FROM products WHERE business_id = $1 AND id = ANY($2::uuid[]) ORDER BY id FOR UPDATE',
      [pair.buyerBusinessId, buyerIds]
    )).rows : [];
    const buyerStock = new Map(buyerProducts.map((item) => [item.id, item.current_stock]));
    if (buyerStock.size !== buyerIds.length) throw conflict('A received product was removed; purchase cannot be cancelled safely');
    for (const item of receipt) {
      const current = buyerStock.get(item.product_id);
      if (compareFixed(current, item.quantity, QTY_SCALE) < 0) {
        throw conflict('Received stock has already been used. Reconcile inventory before cancelling.');
      }
      buyerStock.set(item.product_id, subQty(current, item.quantity));
    }
    for (const [id, stock] of buyerStock.entries()) {
      await c.query('UPDATE products SET current_stock = $3 WHERE business_id = $1 AND id = $2', [pair.buyerBusinessId, id, stock]);
    }

    await setTenant(c, pair.sellerBusinessId, ctx.userId);
    const saleAfter = (await c.query(
      "UPDATE business_transactions SET transaction_status = 'CANCELLED', stock_restored = true, " +
      'cancelled_at = now(), cancelled_by = $3, cancellation_reason = $4 ' +
      'WHERE business_id = $1 AND id = $2 RETURNING *',
      [pair.sellerBusinessId, sale.id, ctx.userId, reason]
    )).rows[0];
    await setTenant(c, pair.buyerBusinessId, ctx.userId);
    const expenseAfter = (await c.query(
      "UPDATE business_transactions SET transaction_status = 'CANCELLED', " +
      'cancelled_at = now(), cancelled_by = $3, cancellation_reason = $4 ' +
      'WHERE business_id = $1 AND id = $2 RETURNING *',
      [pair.buyerBusinessId, expense.id, ctx.userId, reason]
    )).rows[0];

    await writeAudit(c, { ...ctx, businessId: pair.sellerBusinessId }, {
      action: 'b2b.sale_cancelled',
      entityType: 'business_transaction',
      entityId: saleAfter.id,
      before: sale,
      after: saleAfter,
      reason,
    });
    await writeAudit(c, { ...ctx, businessId: pair.buyerBusinessId }, {
      action: 'b2b.purchase_cancelled',
      entityType: 'business_transaction',
      entityId: expenseAfter.id,
      before: expense,
      after: expenseAfter,
      reason,
    });
    return { purchase: expenseAfter, sale: saleAfter };
  });
}

async function updateB2BPayment(ctx, transactionId, side, values) {
  if (!['BUYER', 'SELLER'].includes(side)) throw badRequest('Invalid B2B payment side');
  if (!['UNPAID', 'PAID'].includes(values.payment_status)) {
    throw badRequest('B2B purchases support UNPAID or PAID payment states');
  }
  const method = values.payment_method || 'OTHER';
  if (!PAYMENT_METHODS.includes(method)) throw badRequest('Invalid payment method');

  return withTransaction(async (c) => {
    await setTenant(c, ctx.businessId, ctx.userId);
    const pair = await getB2BPair(c, ctx, transactionId, side);
    if (pair.sale.transaction_status === 'CANCELLED' || pair.expense.transaction_status === 'CANCELLED') {
      throw conflict('Cancelled B2B purchases cannot change payment status');
    }
    if (pair.sale.payment_status === 'PAID' && values.payment_status === 'UNPAID') {
      throw conflict('A paid B2B purchase cannot be changed back to unpaid');
    }

    await setTenant(c, pair.sellerBusinessId, ctx.userId);
    const saleAfter = (await c.query(
      'UPDATE business_transactions SET payment_status = $3, payment_method = $4, transaction_status = $5 ' +
      'WHERE business_id = $1 AND id = $2 RETURNING *',
      [
        pair.sellerBusinessId, pair.sale.id, values.payment_status, method,
        values.payment_status === 'PAID' ? 'COMPLETED' : 'PENDING',
      ]
    )).rows[0];

    await setTenant(c, pair.buyerBusinessId, ctx.userId);
    const expenseAfter = (await c.query(
      'UPDATE business_transactions SET payment_status = $3, payment_method = $4 ' +
      'WHERE business_id = $1 AND id = $2 RETURNING *',
      [pair.buyerBusinessId, pair.expense.id, values.payment_status, method]
    )).rows[0];

    await writeAudit(c, { ...ctx, businessId: pair.sellerBusinessId }, {
      action: 'b2b.sale_payment_updated',
      entityType: 'business_transaction',
      entityId: saleAfter.id,
      before: pair.sale,
      after: saleAfter,
    });
    await writeAudit(c, { ...ctx, businessId: pair.buyerBusinessId }, {
      action: 'b2b.purchase_payment_updated',
      entityType: 'business_transaction',
      entityId: expenseAfter.id,
      before: pair.expense,
      after: expenseAfter,
    });
    return { purchase: expenseAfter, sale: saleAfter };
  });
}

module.exports = {
  listBusinesses,
  listBusinessProducts,
  purchaseStock,
  listPurchases,
  cancelB2B,
  updateB2BPayment,
};
