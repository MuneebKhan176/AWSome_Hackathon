import { useCallback, useEffect, useState } from 'react';
import { fetchPresignedViews } from './api';
import {
  BarSeriesChart,
  DoughnutChart,
  LineSeriesChart,
  MultiLineAreaChart,
  WalletDistributionChart,
  WalletReceiptsBarChart,
} from './DashboardCharts';
import {
  EXPENSE_CATEGORIES,
  EXPENSE_PAYMENT_STATUSES,
  SALE_PAYMENT_STATUSES,
  WALLET_PROVIDERS,
  formatDateTime,
  formatLabel,
  formatMoney,
  todayInputDate,
} from './txUtils';

function addDaysYmd(ymd, deltaDays) {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function ComparisonPill({ pctChange, invertGood = false }) {
  if (pctChange == null) return <span className="text-[11px] text-neutral-500">No prior baseline</span>;
  const num = Number(pctChange);
  const up = num > 0;
  const flat = num === 0;
  const tone = flat
    ? 'text-neutral-400'
    : (invertGood ? !up : up)
      ? 'text-emerald-400'
      : 'text-amber-400';
  return (
    <span className={`text-[11px] font-semibold ${tone}`}>
      {up ? '▲' : num < 0 ? '▼' : '•'} {up ? `+${pctChange}%` : `${pctChange}%`} vs prev period
    </span>
  );
}

function KpiCard({ label, value, comparison, currency, sub = null, badge = null, invertGood = false, highlight = false, onClick = null }) {
  return (
    <div
      className={`panel p-4 ${highlight ? 'border-saffron/40' : ''} ${onClick ? 'cursor-pointer transition hover:border-saffron/60' : ''}`}
      onClick={onClick}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-neutral-500">{label}</p>
        {badge && (
          <span className="rounded-full border border-amber-900/70 bg-[#251a0b] px-2 py-0.5 text-[10px] font-bold text-saffron">
            {badge}
          </span>
        )}
      </div>
      <p className={`mt-2 text-2xl font-extrabold ${highlight ? 'text-saffron' : 'text-white'}`}>
        {currency ? formatMoney(value, currency) : value}
      </p>
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1">
        {comparison ? <ComparisonPill pctChange={comparison.pct_change} invertGood={invertGood} /> : <span className="text-[11px] text-neutral-500">{sub}</span>}
        {comparison && currency && (
          <span className="text-[11px] text-neutral-500">Prev: {formatMoney(comparison.previous, currency)}</span>
        )}
      </div>
    </div>
  );
}

export default function DashboardsPage({ request, token = null, business, activeTab, onTabChange, onDrillDown, onOpenProducts, onError, onNotice }) {
  const role = business?.my_role;
  const canViewFinance = ['OWNER', 'MANAGER'].includes(role);
  const canViewWallets = canViewFinance || Boolean(business?.my_can_approve_payments);
  const branchRestricted = business?.my_branch_id;
  const currency = business?.default_currency || 'PKR';
  const tz = business?.timezone || 'Asia/Karachi';

  const effectiveTab = (activeTab === 'wallets' && canViewWallets)
    ? 'wallets'
    : (!canViewFinance && activeTab !== 'orders')
      ? (canViewWallets ? 'wallets' : 'orders')
      : activeTab;

  const today = todayInputDate(tz);
  const [fromDate, setFromDate] = useState(() => addDaysYmd(today, -29));
  const [toDate, setToDate] = useState(today);
  const [branchId, setBranchId] = useState('');
  const [branches, setBranches] = useState([]);

  // Tab-specific optional filters
  const [spendCategory, setSpendCategory] = useState('');
  const [spendStatus, setSpendStatus] = useState('RECORDED');
  const [spendPayment, setSpendPayment] = useState('');

  const [orderStatus, setOrderStatus] = useState('ALL');
  const [orderPayment, setOrderPayment] = useState('');

  const [earningsScope, setEarningsScope] = useState('COMPLETED');
  const [earningsCategory, setEarningsCategory] = useState('');

  const [walletProvider, setWalletProvider] = useState('');
  const [walletAccountId, setWalletAccountId] = useState('');
  const [proofThumbs, setProofThumbs] = useState({});
  const [reviewBusyId, setReviewBusyId] = useState('');
  const [rejectDraft, setRejectDraft] = useState(null); // { order, reason }

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (branchRestricted) return;
    request('business/branches', { query: { limit: 100 } })
      .then((res) => setBranches(res.data || []))
      .catch(() => {});
  }, [branchRestricted, request]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      let query = {
        from: fromDate || undefined,
        to: toDate || undefined,
        branch_id: !branchRestricted && branchId ? branchId : undefined,
      };
      if (effectiveTab === 'spendings') {
        query = {
          ...query,
          category: spendCategory || undefined,
          status: spendStatus || undefined,
          payment_status: spendPayment || undefined,
        };
      } else if (effectiveTab === 'orders') {
        query = {
          ...query,
          status: orderStatus || undefined,
          payment_status: orderPayment || undefined,
        };
      } else if (effectiveTab === 'wallets') {
        query = {
          ...query,
          provider: walletProvider || undefined,
          payment_account_id: walletAccountId || undefined,
        };
      } else {
        query = {
          ...query,
          status: earningsScope || undefined,
          category: earningsCategory || undefined,
        };
      }
      const res = await request(`dashboards/${effectiveTab}`, { query });
      setData(res.data);
      if (effectiveTab === 'wallets' && token && business?.id && res.data?.pending_approvals?.length) {
        const keys = res.data.pending_approvals.map((p) => p.payment_proof_s3_key).filter(Boolean);
        fetchPresignedViews(keys, { token, businessId: business.id })
          .then((urls) => setProofThumbs(urls))
          .catch(() => {});
      } else if (effectiveTab === 'wallets') {
        setProofThumbs({});
      }
    } catch (err) {
      onError(err.message);
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [
    request, effectiveTab, fromDate, toDate, branchRestricted, branchId,
    spendCategory, spendStatus, spendPayment, orderStatus, orderPayment,
    earningsScope, earningsCategory, walletProvider, walletAccountId, token, business?.id, onError,
  ]);

  useEffect(() => { load(); }, [load]);

  const handleWalletApprove = async (order) => {
    setReviewBusyId(order.id);
    onError('');
    try {
      await request(`orders/${order.id}/approve-payment`, { method: 'POST', body: {} });
      onNotice?.(`Payment verified and order ${order.reference_no} marked COMPLETED.`);
      await load();
    } catch (err) {
      onError(err.message);
    } finally {
      setReviewBusyId('');
    }
  };

  const handleWalletRejectSubmit = async (e) => {
    e.preventDefault();
    if (!rejectDraft?.order) return;
    setReviewBusyId(rejectDraft.order.id);
    onError('');
    try {
      await request(`orders/${rejectDraft.order.id}/reject-payment`, {
        method: 'POST',
        body: { reason: rejectDraft.reason.trim() },
      });
      onNotice?.(`Payment rejected for ${rejectDraft.order.reference_no}; order stays PENDING.`);
      setRejectDraft(null);
      await load();
    } catch (err) {
      onError(err.message);
    } finally {
      setReviewBusyId('');
    }
  };

  const applyPreset = (days) => {
    const end = todayInputDate(tz);
    setToDate(end);
    setFromDate(days === 'month' ? `${end.slice(0, 8)}01` : addDaysYmd(end, -(days - 1)));
  };

  const tabs = [
    ...(canViewFinance ? [{ id: 'spendings', label: 'Spendings' }] : []),
    { id: 'orders', label: 'Orders' },
    ...(canViewFinance ? [{ id: 'earnings', label: 'Earnings' }] : []),
    ...(canViewWallets ? [{ id: 'wallets', label: 'Wallets' }] : []),
  ];

  const drillBranch = branchRestricted || branchId || '';

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-1 text-xs font-bold uppercase tracking-[.18em] text-saffron">Analytics · Phase 05</p>
          <h1 className="text-3xl font-extrabold">Business dashboards</h1>
          <p className="mt-1 text-sm text-neutral-500">
            Live SQL aggregations over <code className="text-neutral-300">business_transactions</code> &amp; <code className="text-neutral-300">products</code> · Business day in {tz}.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              className={`rounded-xl border px-4 py-2 text-sm font-bold transition ${
                effectiveTab === tab.id
                  ? 'border-saffron bg-[#251a0b] text-saffron'
                  : 'border-neutral-800 bg-neutral-950 text-neutral-400 hover:border-neutral-600 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Shared filter bar */}
      <div className="panel space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {[['Today', 1], ['7D', 7], ['30D', 30], ['90D', 90], ['This month', 'month']].map(([lbl, arg]) => (
              <button
                key={lbl}
                type="button"
                onClick={() => applyPreset(arg)}
                className="rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-xs font-semibold text-neutral-300 transition hover:border-saffron/60 hover:text-white"
              >
                {lbl}
              </button>
            ))}
          </div>
          {data?.period && (
            <span className="text-xs text-neutral-500">
              {data.period.from} → {data.period.to} ({data.period.days}d) vs {data.previous_period.from} → {data.previous_period.to}
            </span>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <label>
            <span className="field-label">From</span>
            <input type="date" className="field" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
          </label>
          <label>
            <span className="field-label">To</span>
            <input type="date" className="field" value={toDate} onChange={(e) => setToDate(e.target.value)} />
          </label>
          {!branchRestricted && (
            <label>
              <span className="field-label">Branch</span>
              <select className="field" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                <option value="">All branches</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </label>
          )}

          {effectiveTab === 'spendings' && (
            <>
              <label>
                <span className="field-label">Category</span>
                <select className="field" value={spendCategory} onChange={(e) => setSpendCategory(e.target.value)}>
                  <option value="">All categories</option>
                  {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{formatLabel(c)}</option>)}
                </select>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label>
                  <span className="field-label">Status</span>
                  <select className="field" value={spendStatus} onChange={(e) => setSpendStatus(e.target.value)}>
                    <option value="RECORDED">Recorded</option>
                    <option value="CANCELLED">Cancelled</option>
                    <option value="ALL">All</option>
                  </select>
                </label>
                <label>
                  <span className="field-label">Payment</span>
                  <select className="field" value={spendPayment} onChange={(e) => setSpendPayment(e.target.value)}>
                    <option value="">All</option>
                    {EXPENSE_PAYMENT_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </label>
              </div>
            </>
          )}

          {effectiveTab === 'orders' && (
            <label>
              <span className="field-label">Payment status</span>
              <select className="field" value={orderPayment} onChange={(e) => setOrderPayment(e.target.value)}>
                <option value="">All payments</option>
                {SALE_PAYMENT_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
          )}

          {effectiveTab === 'earnings' && (
            <>
              <label>
                <span className="field-label">Sales included</span>
                <select className="field" value={earningsScope} onChange={(e) => setEarningsScope(e.target.value)}>
                  <option value="COMPLETED">Completed sales only</option>
                  <option value="COMPLETED_AND_PENDING">Completed + Pending</option>
                </select>
              </label>
              <label>
                <span className="field-label">Expense category</span>
                <select className="field" value={earningsCategory} onChange={(e) => setEarningsCategory(e.target.value)}>
                  <option value="">All expense categories</option>
                  {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{formatLabel(c)}</option>)}
                </select>
              </label>
            </>
          )}

          {effectiveTab === 'wallets' && (
            <>
              <label>
                <span className="field-label">Wallet provider</span>
                <select className="field" value={walletProvider} onChange={(e) => setWalletProvider(e.target.value)}>
                  <option value="">All providers</option>
                  {WALLET_PROVIDERS.map((p) => <option key={p} value={p}>{formatLabel(p)}</option>)}
                </select>
              </label>
              <label>
                <span className="field-label">Wallet account</span>
                <select className="field" value={walletAccountId} onChange={(e) => setWalletAccountId(e.target.value)}>
                  <option value="">All wallet accounts</option>
                  {(data?.by_wallet || []).map((w) => (
                    <option key={w.payment_account_id} value={w.payment_account_id}>{w.label}</option>
                  ))}
                </select>
              </label>
            </>
          )}
        </div>
      </div>

      {loading ? (
        <div className="panel p-14 text-center text-sm text-neutral-500">Running dashboard aggregations…</div>
      ) : !data ? (
        <div className="panel p-12 text-center text-sm text-neutral-500">Unable to load dashboard data.</div>
      ) : (
        <>
          {/* ── 1. SPENDINGS DASHBOARD ─────────────────────────────────────────── */}
          {effectiveTab === 'spendings' && (
            <div className="space-y-5">
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <KpiCard
                  label="Total spend"
                  value={data.kpis.total_spend.current}
                  comparison={data.kpis.total_spend}
                  currency={currency}
                  invertGood
                  highlight
                  onClick={() => onDrillDown('expenses', {
                    from: fromDate, to: toDate, branch_id: drillBranch, category: spendCategory,
                    status: spendStatus === 'ALL' ? '' : spendStatus, payment_status: spendPayment,
                  })}
                />
                <KpiCard
                  label="Expense records"
                  value={String(data.kpis.expense_count.current)}
                  comparison={data.kpis.expense_count}
                  invertGood
                />
                <KpiCard
                  label="Average expense"
                  value={data.kpis.average_expense}
                  currency={currency}
                  sub="Per recorded entry"
                />
                <KpiCard
                  label="Unpaid spend"
                  value={data.kpis.unpaid_spend}
                  currency={currency}
                  sub="Click to review unpaid"
                  onClick={() => onDrillDown('expenses', {
                    from: fromDate, to: toDate, branch_id: drillBranch, category: spendCategory, payment_status: 'UNPAID',
                  })}
                />
              </div>

              <div className="grid gap-5 xl:grid-cols-2">
                <section className="panel p-5">
                  <div className="mb-4 flex items-center justify-between gap-2">
                    <div>
                      <h2 className="font-bold">Daily spend</h2>
                      <p className="text-xs text-neutral-500">Line: daily SUM(amount) for EXPENSE · click any day to inspect</p>
                    </div>
                    <button
                      type="button"
                      className="text-xs font-semibold text-saffron hover:underline"
                      onClick={() => onDrillDown('expenses', {
                        from: fromDate, to: toDate, branch_id: drillBranch, category: spendCategory,
                        status: spendStatus === 'ALL' ? '' : spendStatus, payment_status: spendPayment,
                      })}
                    >
                      View all expenses ↗
                    </button>
                  </div>
                  <LineSeriesChart
                    data={data.daily}
                    valueKey="amount"
                    countKey="count"
                    currency={currency}
                    label="Spend"
                    onSelectDay={(day) => onDrillDown('expenses', {
                      from: day, to: day, branch_id: drillBranch, category: spendCategory,
                      status: spendStatus === 'ALL' ? '' : spendStatus, payment_status: spendPayment,
                    })}
                  />
                </section>

                <section className="panel p-5">
                  <div className="mb-4">
                    <h2 className="font-bold">Spend by category</h2>
                    <p className="text-xs text-neutral-500">Doughnut: category breakdown · click slice or row to filter expenses</p>
                  </div>
                  <DoughnutChart
                    items={data.by_category}
                    total={data.kpis.total_spend.current}
                    currency={currency}
                    onSelectCategory={(cat) => onDrillDown('expenses', {
                      from: fromDate, to: toDate, branch_id: drillBranch, category: cat,
                      status: spendStatus === 'ALL' ? '' : spendStatus, payment_status: spendPayment,
                    })}
                  />
                </section>
              </div>
            </div>
          )}

          {/* ── 2. ORDERS DASHBOARD ────────────────────────────────────────────── */}
          {effectiveTab === 'orders' && (
            <div className="space-y-5">
              {/* Status chips for pending / completed / cancelled */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setOrderStatus('ALL')}
                    className={`rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                      orderStatus === 'ALL'
                        ? 'border-saffron bg-[#251a0b] text-saffron'
                        : 'border-neutral-800 bg-neutral-950 text-neutral-400 hover:border-neutral-600'
                    }`}
                  >
                    All statuses
                  </button>
                  {(data.status_chips || []).map((chip) => (
                    <button
                      key={chip.status}
                      type="button"
                      onClick={() => setOrderStatus(chip.status)}
                      className={`rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                        orderStatus === chip.status
                          ? 'border-saffron bg-[#251a0b] text-saffron'
                          : 'border-neutral-800 bg-neutral-950 text-neutral-300 hover:border-neutral-600'
                      }`}
                    >
                      {formatLabel(chip.status)}: <strong>{chip.count}</strong> · {formatMoney(chip.amount, currency)}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="text-xs font-semibold text-saffron hover:underline"
                  onClick={() => onDrillDown('orders', {
                    from: fromDate, to: toDate, branch_id: drillBranch,
                    status: orderStatus === 'ALL' ? '' : orderStatus, payment_status: orderPayment,
                  })}
                >
                  Open matching orders ↗
                </button>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <KpiCard
                  label="Orders count"
                  value={String(data.kpis.order_count.current)}
                  comparison={data.kpis.order_count}
                  onClick={() => onDrillDown('orders', {
                    from: fromDate, to: toDate, branch_id: drillBranch,
                    status: orderStatus === 'ALL' ? '' : orderStatus, payment_status: orderPayment,
                  })}
                />
                <KpiCard
                  label="Order value"
                  value={data.kpis.order_value.current}
                  comparison={data.kpis.order_value}
                  currency={currency}
                  highlight
                  onClick={() => onDrillDown('orders', {
                    from: fromDate, to: toDate, branch_id: drillBranch,
                    status: orderStatus === 'ALL' ? '' : orderStatus, payment_status: orderPayment,
                  })}
                />
                <KpiCard
                  label="Average order value"
                  value={data.kpis.average_order_value}
                  currency={currency}
                  sub="Paid + unpaid in scope"
                />
                <KpiCard
                  label="Paid / unpaid split"
                  value={formatMoney(data.kpis.paid_value, currency)}
                  sub={`Unpaid/partial: ${formatMoney(data.kpis.unpaid_value, currency)}`}
                />
              </div>

              <div className="grid gap-5 xl:grid-cols-2">
                <section className="panel p-5">
                  <div className="mb-4">
                    <h2 className="font-bold">Orders per day</h2>
                    <p className="text-xs text-neutral-500">Bar: daily COUNT(*) for SALE · click any bar to inspect orders</p>
                  </div>
                  <BarSeriesChart
                    data={data.daily}
                    countKey="order_count"
                    valueKey="order_value"
                    currency={currency}
                    onSelectDay={(day) => onDrillDown('orders', {
                      from: day, to: day, branch_id: drillBranch,
                      status: orderStatus === 'ALL' ? '' : orderStatus, payment_status: orderPayment,
                    })}
                  />
                </section>

                <section className="panel p-5">
                  <div className="mb-4">
                    <h2 className="font-bold">Daily order value</h2>
                    <p className="text-xs text-neutral-500">Line: daily SUM(amount) for SALE · click any point to inspect orders</p>
                  </div>
                  <LineSeriesChart
                    data={data.daily}
                    valueKey="order_value"
                    countKey="order_count"
                    currency={currency}
                    label="Order value"
                    onSelectDay={(day) => onDrillDown('orders', {
                      from: day, to: day, branch_id: drillBranch,
                      status: orderStatus === 'ALL' ? '' : orderStatus, payment_status: orderPayment,
                    })}
                  />
                </section>
              </div>
            </div>
          )}

          {/* ── 3. EARNINGS DASHBOARD ──────────────────────────────────────────── */}
          {effectiveTab === 'earnings' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-neutral-800 bg-neutral-950 px-4 py-3 text-xs text-neutral-400">
                <span>
                  <strong className="text-neutral-200">{data.estimate_notice.label}</strong>: Completed sales − captured item cost − recorded expenses.
                </span>
                <button
                  type="button"
                  className="font-semibold text-saffron hover:underline"
                  onClick={() => onDrillDown('transactions', { from: fromDate, to: toDate, branch_id: drillBranch })}
                >
                  Inspect source transactions ↗
                </button>
              </div>

              {(data.estimate_notice.is_incomplete || data.estimate_notice.products_missing_cost_count > 0) && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-900/80 bg-[#251a0b] p-4 text-sm text-amber-200">
                  <div>
                    <p className="font-bold text-saffron">
                      {data.estimate_notice.is_incomplete
                        ? 'Earnings estimate is incomplete'
                        : 'Some active products are missing a cost price'}
                    </p>
                    <p className="mt-1 text-xs text-amber-200/80">
                      {data.estimate_notice.is_incomplete
                        ? `${data.estimate_notice.incomplete_orders_count} order(s) (${formatMoney(data.estimate_notice.incomplete_revenue, currency)}) in this range include product(s) lacking a cost price. Missing costs are not treated as zero.`
                        : `${data.estimate_notice.products_missing_cost_count} active product(s) currently have no default cost price.`}
                    </p>
                  </div>
                  <button type="button" className="btn-secondary text-xs" onClick={onOpenProducts}>
                    Review product costs ↗
                  </button>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <KpiCard
                  label="Revenue"
                  value={data.kpis.revenue.current}
                  comparison={data.kpis.revenue}
                  currency={currency}
                  onClick={() => onDrillDown('orders', { from: fromDate, to: toDate, branch_id: drillBranch, status: 'COMPLETED' })}
                />
                <KpiCard
                  label="Captured item cost"
                  value={data.kpis.cost_total.current}
                  comparison={data.kpis.cost_total}
                  currency={currency}
                  invertGood
                  badge={data.estimate_notice.is_incomplete ? 'Incomplete' : null}
                />
                <KpiCard
                  label="Gross profit"
                  value={data.kpis.gross_profit.current}
                  comparison={data.kpis.gross_profit}
                  currency={currency}
                  badge={data.estimate_notice.is_incomplete ? 'Incomplete' : null}
                />
                <KpiCard
                  label="Recorded expenses"
                  value={data.kpis.expenses.current}
                  comparison={data.kpis.expenses}
                  currency={currency}
                  invertGood
                  onClick={() => onDrillDown('expenses', { from: fromDate, to: toDate, branch_id: drillBranch, status: 'RECORDED', category: earningsCategory })}
                />
                <KpiCard
                  label="Estimated operating earnings"
                  value={data.kpis.estimated_operating_earnings.current}
                  comparison={data.kpis.estimated_operating_earnings}
                  currency={currency}
                  highlight
                  badge={data.estimate_notice.is_incomplete ? 'Incomplete' : 'Estimate'}
                />
              </div>

              <section className="panel p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-bold">Sales vs cost vs expenses</h2>
                    <p className="text-xs text-neutral-500">Area/line daily comparison · click any day to view source transactions</p>
                  </div>
                </div>
                <MultiLineAreaChart
                  data={data.daily}
                  currency={currency}
                  onSelectDay={(day) => onDrillDown('transactions', { from: day, to: day, branch_id: drillBranch })}
                />
              </section>
            </div>
          )}

          {/* ── 4. WALLETS & PAYMENT VERIFICATION DASHBOARD ────────────────── */}
          {effectiveTab === 'wallets' && (
            <div className="space-y-5">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <KpiCard
                  label="Verified wallet receipts"
                  value={data.kpis.total_wallet_received.current}
                  comparison={data.kpis.total_wallet_received}
                  currency={currency}
                  highlight
                  badge="Approved only"
                  onClick={() => onDrillDown('orders', { from: fromDate, to: toDate, branch_id: drillBranch, payment_approval_status: 'APPROVED' })}
                />
                <KpiCard
                  label="Verified wallet orders"
                  value={String(data.kpis.verified_wallet_orders.current)}
                  comparison={data.kpis.verified_wallet_orders}
                  onClick={() => onDrillDown('orders', { from: fromDate, to: toDate, branch_id: drillBranch, payment_approval_status: 'APPROVED' })}
                />
                <KpiCard
                  label="Cash / other receipts"
                  value={data.kpis.cash_and_other_received.current}
                  comparison={data.kpis.cash_and_other_received}
                  currency={currency}
                />
                <KpiCard
                  label="Awaiting verification"
                  value={data.kpis.pending_verification_amount}
                  currency={currency}
                  badge={`${data.kpis.pending_verification_count} pending`}
                  sub={`${data.kpis.rejected_count || 0} rejected (${formatMoney(data.kpis.rejected_amount || '0', currency)})`}
                  onClick={() => onDrillDown('orders', { status: 'PENDING', payment_approval_status: 'PENDING_APPROVAL', branch_id: drillBranch })}
                />
              </div>

              <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
                <section className="panel p-5">
                  <div className="mb-4">
                    <h2 className="font-bold">Receipts per wallet account</h2>
                    <p className="text-xs text-neutral-500">
                      Only approved digital orders are counted in Verified Received; unverified orders remain in Pending Approval.
                    </p>
                  </div>
                  <WalletReceiptsBarChart
                    wallets={data.by_wallet}
                    currency={currency}
                    onSelectWallet={(w) => setWalletAccountId((prev) => prev === w.payment_account_id ? '' : w.payment_account_id)}
                  />
                </section>

                <section className="panel p-5">
                  <div className="mb-4">
                    <h2 className="font-bold">Wallet distribution</h2>
                    <p className="text-xs text-neutral-500">Verified share (%) across store wallets &amp; bank accounts</p>
                  </div>
                  <WalletDistributionChart
                    wallets={data.by_wallet}
                    totalReceived={data.kpis.total_wallet_received.current}
                    currency={currency}
                    onSelectWallet={(w) => setWalletAccountId((prev) => prev === w.payment_account_id ? '' : w.payment_account_id)}
                  />
                </section>
              </div>

              <section className="panel overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-800 px-5 py-4">
                  <div>
                    <h2 className="font-bold">Pending payment verification queue</h2>
                    <p className="text-xs text-neutral-500">
                      {data.can_approve_payments
                        ? 'Inspect payment screenshots and approve or reject pending digital orders.'
                        : 'Only the Business Owner or designated Focal Persons can approve these orders.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="text-xs font-semibold text-saffron hover:underline"
                    onClick={() => onDrillDown('orders', { status: 'PENDING', payment_approval_status: 'PENDING_APPROVAL', branch_id: drillBranch })}
                  >
                    Open in Orders ↗
                  </button>
                </div>

                {!data.pending_approvals?.length ? (
                  <div className="p-10 text-center text-sm text-neutral-500">
                    All wallet payment orders have been verified.
                  </div>
                ) : (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Order</th>
                          <th>Receiving wallet</th>
                          <th>Screenshot</th>
                          <th>Amount</th>
                          <th>Created by</th>
                          {data.can_approve_payments && <th>Verification</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {data.pending_approvals.map((ord) => {
                          const thumb = proofThumbs[ord.payment_proof_s3_key];
                          const busy = reviewBusyId === ord.id;
                          return (
                            <tr key={ord.id}>
                              <td>
                                <div className="font-bold text-white">{ord.reference_no}</div>
                                <div className="text-xs text-neutral-500">
                                  {ord.customer_name || 'Walk-in'} · {formatDateTime(ord.created_at)}
                                </div>
                              </td>
                              <td>
                                <div className="font-medium text-neutral-200">{ord.payment_account_label || ord.payment_account_id}</div>
                                <div className="text-xs text-neutral-500">{formatLabel(ord.payment_account_provider)} · {ord.branch_name}</div>
                              </td>
                              <td>
                                {thumb ? (
                                  <a href={thumb} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 text-xs text-saffron hover:underline">
                                    <img src={thumb} alt="Proof" className="h-10 w-10 rounded border border-neutral-800 object-cover" />
                                    <span>Inspect ↗</span>
                                  </a>
                                ) : (
                                  <span className="text-xs text-neutral-500">Attached in S3</span>
                                )}
                              </td>
                              <td className="font-extrabold text-saffron">{formatMoney(ord.amount, currency)}</td>
                              <td className="text-xs text-neutral-300">{ord.created_by_name}</td>
                              {data.can_approve_payments && (
                                <td>
                                  <div className="flex flex-wrap gap-2">
                                    <button
                                      type="button"
                                      disabled={busy}
                                      className="rounded-lg border border-emerald-800 bg-emerald-950/50 px-2.5 py-1 text-xs font-bold text-emerald-300 hover:bg-emerald-900/50"
                                      onClick={() => handleWalletApprove(ord)}
                                    >
                                      {busy ? '…' : 'Approve'}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busy}
                                      className="rounded-lg border border-red-900/70 bg-red-950/30 px-2.5 py-1 text-xs font-semibold text-red-300 hover:bg-red-950/60"
                                      onClick={() => setRejectDraft({ order: ord, reason: '' })}
                                    >
                                      Reject
                                    </button>
                                  </div>
                                </td>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          )}
        </>
      )}

      {rejectDraft && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onMouseDown={(e) => { if (e.target === e.currentTarget) setRejectDraft(null); }}
        >
          <section className="panel w-full max-w-md p-6">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-bold">Reject payment proof</h2>
              <button type="button" onClick={() => setRejectDraft(null)} className="rounded-lg px-2 py-1 text-xl text-neutral-400 hover:bg-neutral-800">×</button>
            </div>
            <p className="mb-3 text-xs text-neutral-400">
              {rejectDraft.order.reference_no} · {formatMoney(rejectDraft.order.amount, currency)}
            </p>
            <form onSubmit={handleWalletRejectSubmit} className="space-y-4">
              <label className="block">
                <span className="field-label">Rejection reason *</span>
                <textarea
                  required
                  minLength={2}
                  maxLength={240}
                  rows={3}
                  className="field"
                  placeholder="Why is this payment screenshot rejected?"
                  value={rejectDraft.reason}
                  onChange={(e) => setRejectDraft({ ...rejectDraft, reason: e.target.value })}
                />
              </label>
              <div className="flex justify-end gap-2">
                <button type="button" className="btn-secondary" onClick={() => setRejectDraft(null)}>Cancel</button>
                <button className="btn" disabled={Boolean(reviewBusyId)}>Confirm reject</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}
