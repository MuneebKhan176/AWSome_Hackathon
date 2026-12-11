const { withTenant } = require('../../platform/database');
const { badRequest, forbidden } = require('../../platform/http/errors');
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

module.exports = {
  getSpendingsDashboard,
  getOrdersDashboard,
  getEarningsDashboard,
  compareFixed,
};
