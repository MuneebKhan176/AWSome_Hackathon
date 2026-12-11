const { withTenant } = require('../../platform/database');
const { badRequest, forbidden } = require('../../platform/http/errors');
const { DIGITAL_WALLET_METHODS } = require('../transactions/constants');
const {
  MONEY_SCALE,
  parseFixed,
  formatFixed,
  subMoney,
  compareFixed,
} = require('../../platform/math/decimal');

const MAX_RANGE_DAYS = 366;

function todayInTimezone(timezone = 'Asia/Karachi') {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone || 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function addDaysYmd(ymd, deltaDays) {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function resolveDateRange(ctx, query) {
  const tz = ctx.timezone || 'Asia/Karachi';
  const today = todayInTimezone(tz);
  const to = query.to || today;
  const from = query.from || addDaysYmd(to, -29);

  const fromMs = Date.parse(`${from}T00:00:00.000Z`);
  const toMs = Date.parse(`${to}T00:00:00.000Z`);
  if (fromMs > toMs) {
    throw badRequest('from date cannot be after to date');
  }
  const days = Math.round((toMs - fromMs) / 86400000) + 1;
  if (days > MAX_RANGE_DAYS) {
    throw badRequest(`Date range cannot exceed ${MAX_RANGE_DAYS} days`);
  }

  const prevTo = addDaysYmd(from, -1);
  const prevFrom = addDaysYmd(prevTo, -(days - 1));
  return { tz, from, to, days, prevFrom, prevTo };
}

async function resolveDashboardBranch(client, ctx, requestedBranchId) {
  if (ctx.branchId) {
    if (requestedBranchId && requestedBranchId !== ctx.branchId) {
      throw forbidden('You can only view dashboards for your assigned branch');
    }
    return ctx.branchId;
  }
  if (!requestedBranchId) return null;

  const branch = (await client.query(
    'SELECT id FROM business_branches WHERE business_id = $1 AND id = $2',
    [ctx.businessId, requestedBranchId]
  )).rows[0];
  if (!branch) throw badRequest('Branch does not exist in this business');
  return branch.id;
}

function percentChangeMoney(currentStr, previousStr) {
  const cur = parseFixed(currentStr, MONEY_SCALE);
  const prev = parseFixed(previousStr, MONEY_SCALE);
  if (prev <= 0n) return null;
  const scaled = ((cur - prev) * 10000n) / prev;
  const neg = scaled < 0n;
  const abs = neg ? -scaled : scaled;
  return `${neg ? '-' : ''}${abs / 100n}.${(abs % 100n).toString().padStart(2, '0')}`;
}

function percentChangeCount(current, previous) {
  if (!previous || previous <= 0) return null;
  const scaled = Math.round(((current - previous) * 10000) / previous);
  const neg = scaled < 0;
  const abs = Math.abs(scaled);
  return `${neg ? '-' : ''}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

function divideMoneyByCount(amountStr, count) {
  if (!count || count <= 0) return '0.0000';
  const total = parseFixed(amountStr, MONEY_SCALE);
  const c = BigInt(count);
  const neg = total < 0n;
  const abs = neg ? -total : total;
  const rounded = (abs + c / 2n) / c;
  return formatFixed(neg && rounded !== 0n ? -rounded : rounded, MONEY_SCALE);
}

function moneyComparison(current, previous) {
  return {
    current,
    previous,
    delta: subMoney(current, previous),
    pct_change: percentChangeMoney(current, previous),
  };
}

function countComparison(current, previous) {
  return {
    current,
    previous,
    delta: current - previous,
    pct_change: percentChangeCount(current, previous),
  };
}

function buildFilterSql(baseParams, conditions) {
  const params = [...baseParams];
  let sql = '';
  for (const [clauseFn, value] of conditions) {
    if (value === undefined || value === null) continue;
    params.push(value);
    sql += clauseFn(params.length);
  }
  return { params, sql };
}

async function getSpendingsDashboard(ctx, query) {
  const { tz, from, to, days, prevFrom, prevTo } = resolveDateRange(ctx, query);
  const statusFilter = query.status || 'RECORDED';

  return withTenant(ctx, async (c) => {
    const branchId = await resolveDashboardBranch(c, ctx, query.branch_id);

    const conditions = [
      [(i) => ` AND t.branch_id = $${i}`, branchId],
      [(i) => ` AND t.category = $${i}`, query.category],
      [(i) => ` AND t.transaction_status = $${i}`, statusFilter === 'ALL' ? null : statusFilter],
      [(i) => ` AND t.payment_status = $${i}`, query.payment_status],
    ];
    const curr = buildFilterSql([ctx.businessId, tz, from, to], conditions);
    const sum = buildFilterSql([ctx.businessId, tz, from, to, prevFrom, prevTo], conditions);

    const dailyRows = (await c.query(
      `WITH days AS (
         SELECT generate_series($3::date, $4::date, interval '1 day')::date AS day
       ),
       agg AS (
         SELECT (t.occurred_at AT TIME ZONE $2)::date AS day,
                COALESCE(SUM(t.amount), 0)::numeric(19,4)::text AS amount,
                COUNT(*)::int AS count
           FROM business_transactions t
          WHERE t.business_id = $1
            AND t.type = 'EXPENSE'
            AND (t.occurred_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date
            ${curr.sql}
          GROUP BY 1
       )
       SELECT to_char(d.day, 'YYYY-MM-DD') AS date,
              COALESCE(a.amount, '0.0000') AS amount,
              COALESCE(a.count, 0)::int AS count
         FROM days d
         LEFT JOIN agg a ON a.day = d.day
        ORDER BY d.day`,
      curr.params
    )).rows;

    const categoryRows = (await c.query(
      `SELECT t.category,
              COALESCE(SUM(t.amount), 0)::numeric(19,4)::text AS amount,
              COUNT(*)::int AS count
         FROM business_transactions t
        WHERE t.business_id = $1
          AND t.type = 'EXPENSE'
          AND (t.occurred_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date
          ${curr.sql}
        GROUP BY t.category
        ORDER BY SUM(t.amount) DESC, t.category`,
      curr.params
    )).rows;

    const summary = (await c.query(
      `SELECT
         COALESCE(SUM(t.amount) FILTER (WHERE (t.occurred_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date), 0)::numeric(19,4)::text AS current_spend,
         COUNT(*) FILTER (WHERE (t.occurred_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date)::int AS current_count,
         COALESCE(SUM(t.amount) FILTER (WHERE (t.occurred_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date AND t.payment_status = 'UNPAID'), 0)::numeric(19,4)::text AS unpaid_spend,
         COALESCE(SUM(t.amount) FILTER (WHERE (t.occurred_at AT TIME ZONE $2)::date BETWEEN $5::date AND $6::date), 0)::numeric(19,4)::text AS prev_spend,
         COUNT(*) FILTER (WHERE (t.occurred_at AT TIME ZONE $2)::date BETWEEN $5::date AND $6::date)::int AS prev_count
       FROM business_transactions t
      WHERE t.business_id = $1
        AND t.type = 'EXPENSE'
        AND (t.occurred_at AT TIME ZONE $2)::date BETWEEN $5::date AND $4::date
        ${sum.sql}`,
      sum.params
    )).rows[0];

    const totalSpend = summary.current_spend;
    const totalNum = parseFixed(totalSpend, MONEY_SCALE);
    const byCategory = categoryRows.map((row) => {
      let sharePct = '0.00';
      if (totalNum > 0n) {
        const part = parseFixed(row.amount, MONEY_SCALE);
        const scaled = (part * 10000n) / totalNum;
        sharePct = `${scaled / 100n}.${(scaled % 100n).toString().padStart(2, '0')}`;
      }
      return {
        category: row.category,
        amount: row.amount,
        count: row.count,
        share_pct: sharePct,
      };
    });

    return {
      period: { from, to, days, timezone: tz },
      previous_period: { from: prevFrom, to: prevTo, days },
      filters: {
        branch_id: branchId,
        category: query.category || null,
        status: statusFilter,
        payment_status: query.payment_status || null,
      },
      kpis: {
        total_spend: moneyComparison(summary.current_spend, summary.prev_spend),
        expense_count: countComparison(summary.current_count, summary.prev_count),
        average_expense: divideMoneyByCount(summary.current_spend, summary.current_count),
        unpaid_spend: summary.unpaid_spend,
      },
      daily: dailyRows,
      by_category: byCategory,
    };
  });
}

async function getOrdersDashboard(ctx, query) {
  const { tz, from, to, days, prevFrom, prevTo } = resolveDateRange(ctx, query);
  const statusFilter = query.status || 'ALL';

  return withTenant(ctx, async (c) => {
    const branchId = await resolveDashboardBranch(c, ctx, query.branch_id);

    const baseConditions = [
      [(i) => ` AND t.branch_id = $${i}`, branchId],
      [(i) => ` AND t.payment_status = $${i}`, query.payment_status],
    ];
    const chips = buildFilterSql([ctx.businessId, tz, from, to], baseConditions);

    const chipRows = (await c.query(
      `SELECT t.transaction_status AS status,
              COUNT(*)::int AS count,
              COALESCE(SUM(t.amount), 0)::numeric(19,4)::text AS amount
         FROM business_transactions t
        WHERE t.business_id = $1
          AND t.type = 'SALE'
          AND (t.occurred_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date
          ${chips.sql}
        GROUP BY t.transaction_status`,
      chips.params
    )).rows;

    const chipMap = new Map(chipRows.map((r) => [r.status, r]));
    const statusChips = ['COMPLETED', 'PENDING', 'CANCELLED'].map((st) => ({
      status: st,
      count: chipMap.get(st)?.count || 0,
      amount: chipMap.get(st)?.amount || '0.0000',
    }));

    const fullConditions = [
      ...baseConditions,
      [(i) => ` AND t.transaction_status = $${i}`, statusFilter === 'ALL' ? null : statusFilter],
    ];
    const curr = buildFilterSql([ctx.businessId, tz, from, to], fullConditions);
    const sum = buildFilterSql([ctx.businessId, tz, from, to, prevFrom, prevTo], fullConditions);

    const dailyRows = (await c.query(
      `WITH days AS (
         SELECT generate_series($3::date, $4::date, interval '1 day')::date AS day
       ),
       agg AS (
         SELECT (t.occurred_at AT TIME ZONE $2)::date AS day,
                COUNT(*)::int AS order_count,
                COALESCE(SUM(t.amount), 0)::numeric(19,4)::text AS order_value
           FROM business_transactions t
          WHERE t.business_id = $1
            AND t.type = 'SALE'
            AND (t.occurred_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date
            ${curr.sql}
          GROUP BY 1
       )
       SELECT to_char(d.day, 'YYYY-MM-DD') AS date,
              COALESCE(a.order_count, 0)::int AS order_count,
              COALESCE(a.order_value, '0.0000') AS order_value
         FROM days d
         LEFT JOIN agg a ON a.day = d.day
        ORDER BY d.day`,
      curr.params
    )).rows;

    const summary = (await c.query(
      `SELECT
         COUNT(*) FILTER (WHERE (t.occurred_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date)::int AS current_orders,
         COALESCE(SUM(t.amount) FILTER (WHERE (t.occurred_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date), 0)::numeric(19,4)::text AS current_value,
         COALESCE(SUM(t.amount) FILTER (WHERE (t.occurred_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date AND t.payment_status = 'PAID'), 0)::numeric(19,4)::text AS paid_value,
         COALESCE(SUM(t.amount) FILTER (WHERE (t.occurred_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date AND t.payment_status IN ('UNPAID', 'PARTIAL')), 0)::numeric(19,4)::text AS unpaid_value,
         COUNT(*) FILTER (WHERE (t.occurred_at AT TIME ZONE $2)::date BETWEEN $5::date AND $6::date)::int AS prev_orders,
         COALESCE(SUM(t.amount) FILTER (WHERE (t.occurred_at AT TIME ZONE $2)::date BETWEEN $5::date AND $6::date), 0)::numeric(19,4)::text AS prev_value
       FROM business_transactions t
      WHERE t.business_id = $1
        AND t.type = 'SALE'
        AND (t.occurred_at AT TIME ZONE $2)::date BETWEEN $5::date AND $4::date
        ${sum.sql}`,
      sum.params
    )).rows[0];

    return {
      period: { from, to, days, timezone: tz },
      previous_period: { from: prevFrom, to: prevTo, days },
      filters: {
        branch_id: branchId,
        status: statusFilter,
        payment_status: query.payment_status || null,
      },
      status_chips: statusChips,
      kpis: {
        order_count: countComparison(summary.current_orders, summary.prev_orders),
        order_value: moneyComparison(summary.current_value, summary.prev_value),
        average_order_value: divideMoneyByCount(summary.current_value, summary.current_orders),
        paid_value: summary.paid_value,
        unpaid_value: summary.unpaid_value,
      },
      daily: dailyRows,
    };
  });
}

async function getEarningsDashboard(ctx, query) {
  const { tz, from, to, days, prevFrom, prevTo } = resolveDateRange(ctx, query);
  const statusScope = query.status || 'COMPLETED';
  const saleStatuses = statusScope === 'COMPLETED_AND_PENDING' ? ['COMPLETED', 'PENDING'] : ['COMPLETED'];

  return withTenant(ctx, async (c) => {
    const branchId = await resolveDashboardBranch(c, ctx, query.branch_id);

    const currParams = [ctx.businessId, tz, from, to, saleStatuses];
    let currBranchClause = '';
    if (branchId) {
      currParams.push(branchId);
      currBranchClause = ` AND t.branch_id = $${currParams.length}`;
    }
    let currExpenseCategoryClause = '';
    if (query.category) {
      currParams.push(query.category);
      currExpenseCategoryClause = ` AND t.category = $${currParams.length}`;
    }

    const dailyRaw = (await c.query(
      `WITH days AS (
         SELECT generate_series($3::date, $4::date, interval '1 day')::date AS day
       ),
       sales AS (
         SELECT (t.occurred_at AT TIME ZONE $2)::date AS day,
                COALESCE(SUM(t.amount), 0)::numeric(19,4)::text AS revenue,
                COALESCE(SUM(t.cost_total), 0)::numeric(19,4)::text AS cost_total,
                COUNT(*)::int AS sale_count,
                BOOL_OR(t.has_incomplete_cost) AS has_incomplete_cost
           FROM business_transactions t
          WHERE t.business_id = $1
            AND t.type = 'SALE'
            AND t.transaction_status = ANY($5::text[])
            AND (t.occurred_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date
            ${currBranchClause}
          GROUP BY 1
       ),
       exps AS (
         SELECT (t.occurred_at AT TIME ZONE $2)::date AS day,
                COALESCE(SUM(t.amount), 0)::numeric(19,4)::text AS expenses,
                COUNT(*)::int AS expense_count
           FROM business_transactions t
          WHERE t.business_id = $1
            AND t.type = 'EXPENSE'
            AND t.transaction_status = 'RECORDED'
            AND (t.occurred_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date
            ${currBranchClause}
            ${currExpenseCategoryClause}
          GROUP BY 1
       )
       SELECT to_char(d.day, 'YYYY-MM-DD') AS date,
              COALESCE(s.revenue, '0.0000') AS revenue,
              COALESCE(s.cost_total, '0.0000') AS cost_total,
              COALESCE(e.expenses, '0.0000') AS expenses,
              COALESCE(s.sale_count, 0)::int AS sale_count,
              COALESCE(e.expense_count, 0)::int AS expense_count,
              COALESCE(s.has_incomplete_cost, false) AS has_incomplete_cost
         FROM days d
         LEFT JOIN sales s ON s.day = d.day
         LEFT JOIN exps e ON e.day = d.day
        ORDER BY d.day`,
      currParams
    )).rows;

    const daily = dailyRaw.map((row) => {
      const grossProfit = subMoney(row.revenue, row.cost_total);
      const estimatedOperatingEarnings = subMoney(grossProfit, row.expenses);
      return {
        ...row,
        gross_profit: grossProfit,
        estimated_operating_earnings: estimatedOperatingEarnings,
      };
    });

    const sumParams = [ctx.businessId, tz, from, to, prevFrom, prevTo, saleStatuses];
    let sumBranchClause = '';
    if (branchId) {
      sumParams.push(branchId);
      sumBranchClause = ` AND t.branch_id = $${sumParams.length}`;
    }
    let sumExpenseCategoryClause = '';
    if (query.category) {
      sumParams.push(query.category);
      sumExpenseCategoryClause = ` AND t.category = $${sumParams.length}`;
    }

    const summary = (await c.query(
      `SELECT
         COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'SALE' AND t.transaction_status = ANY($7::text[]) AND (t.occurred_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date), 0)::numeric(19,4)::text AS curr_revenue,
         COALESCE(SUM(t.cost_total) FILTER (WHERE t.type = 'SALE' AND t.transaction_status = ANY($7::text[]) AND (t.occurred_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date), 0)::numeric(19,4)::text AS curr_cost,
         COUNT(*) FILTER (WHERE t.type = 'SALE' AND t.transaction_status = ANY($7::text[]) AND (t.occurred_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date AND t.has_incomplete_cost)::int AS curr_incomplete_orders,
         COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'SALE' AND t.transaction_status = ANY($7::text[]) AND (t.occurred_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date AND t.has_incomplete_cost), 0)::numeric(19,4)::text AS curr_incomplete_revenue,

         COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'SALE' AND t.transaction_status = ANY($7::text[]) AND (t.occurred_at AT TIME ZONE $2)::date BETWEEN $5::date AND $6::date), 0)::numeric(19,4)::text AS prev_revenue,
         COALESCE(SUM(t.cost_total) FILTER (WHERE t.type = 'SALE' AND t.transaction_status = ANY($7::text[]) AND (t.occurred_at AT TIME ZONE $2)::date BETWEEN $5::date AND $6::date), 0)::numeric(19,4)::text AS prev_cost,

         COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'EXPENSE' AND t.transaction_status = 'RECORDED' AND (t.occurred_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date ${sumExpenseCategoryClause}), 0)::numeric(19,4)::text AS curr_expenses,
         COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'EXPENSE' AND t.transaction_status = 'RECORDED' AND (t.occurred_at AT TIME ZONE $2)::date BETWEEN $5::date AND $6::date ${sumExpenseCategoryClause}), 0)::numeric(19,4)::text AS prev_expenses
       FROM business_transactions t
      WHERE t.business_id = $1
        AND (t.occurred_at AT TIME ZONE $2)::date BETWEEN $5::date AND $4::date
        ${sumBranchClause}`,
      sumParams
    )).rows[0];

    const productCostStats = (await c.query(
      `SELECT COUNT(*) FILTER (WHERE default_cost_price IS NULL)::int AS missing_cost_products,
              COUNT(*)::int AS active_products
         FROM products
        WHERE business_id = $1 AND is_active = true`,
      [ctx.businessId]
    )).rows[0];

    const currGross = subMoney(summary.curr_revenue, summary.curr_cost);
    const prevGross = subMoney(summary.prev_revenue, summary.prev_cost);
    const currOperating = subMoney(currGross, summary.curr_expenses);
    const prevOperating = subMoney(prevGross, summary.prev_expenses);

    const incompleteOrdersCount = summary.curr_incomplete_orders;
    const isEstimateIncomplete = incompleteOrdersCount > 0;

    return {
      period: { from, to, days, timezone: tz },
      previous_period: { from: prevFrom, to: prevTo, days },
      filters: {
        branch_id: branchId,
        status: statusScope,
        category: query.category || null,
      },
      estimate_notice: {
        label: 'Estimated operating earnings (not audited net profit)',
        is_incomplete: isEstimateIncomplete,
        incomplete_orders_count: incompleteOrdersCount,
        incomplete_revenue: summary.curr_incomplete_revenue,
        products_missing_cost_count: productCostStats.missing_cost_products,
        active_products_count: productCostStats.active_products,
      },
      kpis: {
        revenue: moneyComparison(summary.curr_revenue, summary.prev_revenue),
        cost_total: moneyComparison(summary.curr_cost, summary.prev_cost),
        gross_profit: moneyComparison(currGross, prevGross),
        expenses: moneyComparison(summary.curr_expenses, summary.prev_expenses),
        estimated_operating_earnings: moneyComparison(currOperating, prevOperating),
      },
      daily,
    };
  });
}

function percentShareMoney(partStr, totalStr) {
  const total = parseFixed(totalStr, MONEY_SCALE);
  if (total <= 0n) return '0.00';
  const part = parseFixed(partStr, MONEY_SCALE);
  const scaled = (part * 10000n + total / 2n) / total;
  return `${scaled / 100n}.${(scaled % 100n).toString().padStart(2, '0')}`;
}

async function getWalletsDashboard(ctx, query) {
  const { tz, from, to, days, prevFrom, prevTo } = resolveDateRange(ctx, query);

  return withTenant(ctx, async (c) => {
    const prefsRow = (await c.query(
      'SELECT preferences FROM business_settings WHERE business_id = $1',
      [ctx.businessId]
    )).rows[0];
    const prefs = prefsRow?.preferences || {};
    const focalIds = Array.isArray(prefs.payment_focal_user_ids) ? prefs.payment_focal_user_ids : [];
    const canApprovePayments = ctx.role === 'OWNER' || focalIds.includes(ctx.userId);
    if (!['OWNER', 'MANAGER'].includes(ctx.role) && !canApprovePayments) {
      throw forbidden('Only owners, managers, or designated payment focal persons can view wallet analytics');
    }

    const branchId = await resolveDashboardBranch(c, ctx, query.branch_id);
    const configuredAccounts = Array.isArray(prefs.payment_accounts) ? prefs.payment_accounts : [];

    // Summary query: $1 business_id, $2 tz, $3 from, $4 to, $5 prevFrom, $6 prevTo, $7 wallet methods
    const sumParams = [ctx.businessId, tz, from, to, prevFrom, prevTo, DIGITAL_WALLET_METHODS];
    const extraFilters = [];
    if (branchId) {
      sumParams.push(branchId);
      extraFilters.push(`AND t.branch_id = $${sumParams.length}`);
    }
    if (query.provider) {
      sumParams.push(query.provider);
      extraFilters.push(`AND t.payment_account_provider = $${sumParams.length}`);
    }
    if (query.payment_account_id) {
      sumParams.push(query.payment_account_id);
      extraFilters.push(`AND t.payment_account_id = $${sumParams.length}`);
    }
    const extraSql = extraFilters.join(' ');

    const summary = (await c.query(
      `SELECT
         COALESCE(SUM(t.amount) FILTER (
           WHERE t.payment_method = ANY($7::text[])
             AND t.transaction_status = 'COMPLETED'
             AND t.payment_approval_status = 'APPROVED'
             AND (t.occurred_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date
             ${extraSql}
         ), 0)::numeric(19,4)::text AS curr_wallet_received,
         COALESCE(SUM(t.amount) FILTER (
           WHERE t.payment_method = ANY($7::text[])
             AND t.transaction_status = 'COMPLETED'
             AND t.payment_approval_status = 'APPROVED'
             AND (t.occurred_at AT TIME ZONE $2)::date BETWEEN $5::date AND $6::date
             ${extraSql}
         ), 0)::numeric(19,4)::text AS prev_wallet_received,
         COUNT(*) FILTER (
           WHERE t.payment_method = ANY($7::text[])
             AND t.transaction_status = 'COMPLETED'
             AND t.payment_approval_status = 'APPROVED'
             AND (t.occurred_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date
             ${extraSql}
         )::int AS curr_verified_wallet_orders,
         COUNT(*) FILTER (
           WHERE t.payment_method = ANY($7::text[])
             AND t.transaction_status = 'COMPLETED'
             AND t.payment_approval_status = 'APPROVED'
             AND (t.occurred_at AT TIME ZONE $2)::date BETWEEN $5::date AND $6::date
             ${extraSql}
         )::int AS prev_verified_wallet_orders,
         COALESCE(SUM(t.amount) FILTER (
           WHERE NOT (t.payment_method = ANY($7::text[]))
             AND t.transaction_status = 'COMPLETED'
             AND t.payment_status = 'PAID'
             AND (t.occurred_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date
             ${branchId ? 'AND t.branch_id = $8' : ''}
         ), 0)::numeric(19,4)::text AS curr_other_received,
         COALESCE(SUM(t.amount) FILTER (
           WHERE NOT (t.payment_method = ANY($7::text[]))
             AND t.transaction_status = 'COMPLETED'
             AND t.payment_status = 'PAID'
             AND (t.occurred_at AT TIME ZONE $2)::date BETWEEN $5::date AND $6::date
             ${branchId ? 'AND t.branch_id = $8' : ''}
         ), 0)::numeric(19,4)::text AS prev_other_received,
         COALESCE(SUM(t.amount) FILTER (
           WHERE t.transaction_status = 'PENDING'
             AND t.payment_approval_status = 'PENDING_APPROVAL'
             AND (t.occurred_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date
             ${extraSql}
         ), 0)::numeric(19,4)::text AS curr_pending_amount,
         COUNT(*) FILTER (
           WHERE t.transaction_status = 'PENDING'
             AND t.payment_approval_status = 'PENDING_APPROVAL'
             AND (t.occurred_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date
             ${extraSql}
         )::int AS curr_pending_count,
         COALESCE(SUM(t.amount) FILTER (
           WHERE t.transaction_status = 'PENDING'
             AND t.payment_approval_status = 'REJECTED'
             AND (t.occurred_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date
             ${extraSql}
         ), 0)::numeric(19,4)::text AS curr_rejected_amount,
         COUNT(*) FILTER (
           WHERE t.transaction_status = 'PENDING'
             AND t.payment_approval_status = 'REJECTED'
             AND (t.occurred_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date
             ${extraSql}
         )::int AS curr_rejected_count
       FROM business_transactions t
      WHERE t.business_id = $1
        AND t.type = 'SALE'
        AND (t.occurred_at AT TIME ZONE $2)::date BETWEEN $5::date AND $4::date`,
      sumParams
    )).rows[0];

    // Grouped by wallet account: $1 business_id, $2 tz, $3 from, $4 to, $5 wallet methods
    const grpParams = [ctx.businessId, tz, from, to, DIGITAL_WALLET_METHODS];
    const grpFilters = [];
    if (branchId) {
      grpParams.push(branchId);
      grpFilters.push(`AND t.branch_id = $${grpParams.length}`);
    }
    if (query.provider) {
      grpParams.push(query.provider);
      grpFilters.push(`AND t.payment_account_provider = $${grpParams.length}`);
    }
    if (query.payment_account_id) {
      grpParams.push(query.payment_account_id);
      grpFilters.push(`AND t.payment_account_id = $${grpParams.length}`);
    }
    const grpSql = grpFilters.join(' ');

    const byWalletRows = (await c.query(
      `SELECT t.payment_account_id,
              MAX(t.payment_account_label) AS payment_account_label,
              MAX(t.payment_account_provider) AS payment_account_provider,
              COALESCE(SUM(t.amount) FILTER (
                WHERE t.transaction_status = 'COMPLETED' AND t.payment_approval_status = 'APPROVED'
              ), 0)::numeric(19,4)::text AS received_amount,
              COUNT(*) FILTER (
                WHERE t.transaction_status = 'COMPLETED' AND t.payment_approval_status = 'APPROVED'
              )::int AS received_count,
              COALESCE(SUM(t.amount) FILTER (
                WHERE t.transaction_status = 'PENDING' AND t.payment_approval_status = 'PENDING_APPROVAL'
              ), 0)::numeric(19,4)::text AS pending_amount,
              COUNT(*) FILTER (
                WHERE t.transaction_status = 'PENDING' AND t.payment_approval_status = 'PENDING_APPROVAL'
              )::int AS pending_count,
              COUNT(*) FILTER (
                WHERE t.transaction_status = 'PENDING' AND t.payment_approval_status = 'REJECTED'
              )::int AS rejected_count
         FROM business_transactions t
        WHERE t.business_id = $1
          AND t.type = 'SALE'
          AND t.payment_method = ANY($5::text[])
          AND t.payment_account_id IS NOT NULL
          AND (t.occurred_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date
          ${grpSql}
        GROUP BY t.payment_account_id`,
      grpParams
    )).rows;

    const walletMap = new Map();
    for (const acc of configuredAccounts) {
      if (query.provider && acc.provider !== query.provider) continue;
      if (query.payment_account_id && acc.id !== query.payment_account_id) continue;
      walletMap.set(acc.id, {
        payment_account_id: acc.id,
        label: acc.label,
        provider: acc.provider,
        account_title: acc.account_title,
        account_number: acc.account_number,
        is_active: acc.is_active !== false,
        received_amount: '0.0000',
        received_count: 0,
        pending_amount: '0.0000',
        pending_count: 0,
        rejected_count: 0,
        share_pct: '0.00',
      });
    }
    for (const row of byWalletRows) {
      const existing = walletMap.get(row.payment_account_id);
      if (existing) {
        existing.received_amount = row.received_amount;
        existing.received_count = row.received_count;
        existing.pending_amount = row.pending_amount;
        existing.pending_count = row.pending_count;
        existing.rejected_count = row.rejected_count;
      } else {
        walletMap.set(row.payment_account_id, {
          payment_account_id: row.payment_account_id,
          label: row.payment_account_label || row.payment_account_id,
          provider: row.payment_account_provider || 'OTHER',
          account_title: null,
          account_number: null,
          is_active: false,
          received_amount: row.received_amount,
          received_count: row.received_count,
          pending_amount: row.pending_amount,
          pending_count: row.pending_count,
          rejected_count: row.rejected_count,
          share_pct: '0.00',
        });
      }
    }

    const byWallet = [...walletMap.values()]
      .map((item) => ({
        ...item,
        share_pct: percentShareMoney(item.received_amount, summary.curr_wallet_received),
      }))
      .sort((a, b) => {
        const cmpRec = compareFixed(b.received_amount, a.received_amount, MONEY_SCALE);
        if (cmpRec !== 0) return cmpRec;
        return compareFixed(b.pending_amount, a.pending_amount, MONEY_SCALE);
      });

    // Daily trend: $1 business_id, $2 tz, $3 from, $4 to, $5 wallet methods
    const dailyParams = [ctx.businessId, tz, from, to, DIGITAL_WALLET_METHODS];
    const dailyFilters = [];
    if (branchId) {
      dailyParams.push(branchId);
      dailyFilters.push(`AND t.branch_id = $${dailyParams.length}`);
    }
    if (query.provider) {
      dailyParams.push(query.provider);
      dailyFilters.push(`AND t.payment_account_provider = $${dailyParams.length}`);
    }
    if (query.payment_account_id) {
      dailyParams.push(query.payment_account_id);
      dailyFilters.push(`AND t.payment_account_id = $${dailyParams.length}`);
    }
    const dailySql = dailyFilters.join(' ');

    const daily = (await c.query(
      `WITH days AS (
         SELECT generate_series($3::date, $4::date, interval '1 day')::date AS day
       ),
       agg AS (
         SELECT (t.occurred_at AT TIME ZONE $2)::date AS day,
                COALESCE(SUM(t.amount) FILTER (
                  WHERE t.payment_method = ANY($5::text[])
                    AND t.transaction_status = 'COMPLETED'
                    AND t.payment_approval_status = 'APPROVED'
                    ${dailySql}
                ), 0)::numeric(19,4)::text AS wallet_received,
                COALESCE(SUM(t.amount) FILTER (
                  WHERE NOT (t.payment_method = ANY($5::text[]))
                    AND t.transaction_status = 'COMPLETED'
                    AND t.payment_status = 'PAID'
                    ${branchId ? 'AND t.branch_id = $6' : ''}
                ), 0)::numeric(19,4)::text AS cash_received,
                COALESCE(SUM(t.amount) FILTER (
                  WHERE t.transaction_status = 'PENDING'
                    AND t.payment_approval_status = 'PENDING_APPROVAL'
                    ${dailySql}
                ), 0)::numeric(19,4)::text AS pending_approval_amount
           FROM business_transactions t
          WHERE t.business_id = $1
            AND t.type = 'SALE'
            AND (t.occurred_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date
          GROUP BY 1
       )
       SELECT to_char(d.day, 'YYYY-MM-DD') AS date,
              COALESCE(a.wallet_received, '0.0000') AS wallet_received,
              COALESCE(a.cash_received, '0.0000') AS cash_received,
              COALESCE(a.pending_approval_amount, '0.0000') AS pending_approval_amount
         FROM days d
         LEFT JOIN agg a ON a.day = d.day
        ORDER BY d.day`,
      dailyParams
    )).rows;

    // Pending approvals queue (latest 25 orders awaiting verification)
    const queueParams = [ctx.businessId];
    const queueFilters = [];
    if (branchId) {
      queueParams.push(branchId);
      queueFilters.push(`AND t.branch_id = $${queueParams.length}`);
    }
    if (query.provider) {
      queueParams.push(query.provider);
      queueFilters.push(`AND t.payment_account_provider = $${queueParams.length}`);
    }
    if (query.payment_account_id) {
      queueParams.push(query.payment_account_id);
      queueFilters.push(`AND t.payment_account_id = $${queueParams.length}`);
    }

    const pendingApprovals = (await c.query(
      `SELECT t.id, t.reference_no, t.customer_name, t.amount, t.payment_method,
              t.payment_account_id, t.payment_account_label, t.payment_account_provider,
              t.payment_proof_s3_key, t.payment_approval_status,
              t.branch_id, b.name AS branch_name, u.full_name AS created_by_name,
              t.occurred_at, t.created_at
         FROM business_transactions t
         JOIN business_branches b ON b.business_id = t.business_id AND b.id = t.branch_id
         JOIN app_users u ON u.id = t.created_by
        WHERE t.business_id = $1
          AND t.type = 'SALE'
          AND t.transaction_status = 'PENDING'
          AND t.payment_approval_status = 'PENDING_APPROVAL'
          ${queueFilters.join(' ')}
        ORDER BY t.created_at DESC
        LIMIT 25`,
      queueParams
    )).rows;

    return {
      period: { from, to, days, timezone: tz },
      previous_period: { from: prevFrom, to: prevTo, days },
      can_approve_payments: canApprovePayments,
      filters: {
        branch_id: branchId,
        provider: query.provider || null,
        payment_account_id: query.payment_account_id || null,
      },
      kpis: {
        total_wallet_received: moneyComparison(summary.curr_wallet_received, summary.prev_wallet_received),
        verified_wallet_orders: countComparison(summary.curr_verified_wallet_orders, summary.prev_verified_wallet_orders),
        cash_and_other_received: moneyComparison(summary.curr_other_received, summary.prev_other_received),
        pending_verification_amount: summary.curr_pending_amount,
        pending_verification_count: summary.curr_pending_count,
        rejected_amount: summary.curr_rejected_amount,
        rejected_count: summary.curr_rejected_count,
      },
      by_wallet: byWallet,
      daily,
      pending_approvals: pendingApprovals,
    };
  });
}

module.exports = {
  getSpendingsDashboard,
  getOrdersDashboard,
  getEarningsDashboard,
  getWalletsDashboard,
  compareFixed,
};
