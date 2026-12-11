import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchPresignedViews } from './api';
import {
  BarSeriesChart,
  HorizontalBarPattern,
  LineSeriesChart,
  MultiLineAreaChart,
  RingBreakdownChart,
} from './DashboardCharts';
import {
  APPROVAL_BADGE,
  STATUS_BADGE,
  formatLabel,
  formatMoney,
  todayInTz,
  ymdShift,
} from './txUtils';

const PRESETS = [
  { id: '7d', label: '7D', days: 7 },
  { id: '14d', label: '14D', days: 14 },
  { id: '30d', label: '30D', days: 30 },
];

const STATUS_COLORS = {
  COMPLETED: '#34d399',
  PENDING: '#ff9900',
  CANCELLED: '#f87171',
};

const METHOD_COLORS = {
  CASH: '#34d399',
  MOBILE_WALLET: '#ff9900',
  BANK_TRANSFER: '#38bdf8',
  CARD: '#a78bfa',
  CREDIT: '#fbbf24',
  OTHER: '#94a3b8',
};

function DeltaBadge({ pct }) {
  if (pct === null || pct === undefined) {
    return <span className="text-[11px] text-neutral-500">No prior baseline</span>;
  }
  const num = Number(pct);
  const up = num >= 0;
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${
      up ? 'bg-emerald-950/60 text-emerald-300' : 'bg-red-950/60 text-red-300'
    }`}>
      {up ? '▲' : '▼'} {up ? '+' : ''}{pct}% vs prev
    </span>
  );
}

export default function OverviewPage({
  request,
  token,
  business,
  user,
  logoUrl,
  canManageExpenses,
  canWriteOrders,
  onNavigate,
  onDrillDown,
  refreshSignal = 0,
}) {
  const tz = business?.timezone || 'Asia/Karachi';
  const currency = business?.default_currency || 'PKR';

  const [preset, setPreset] = useState('30d');
  const [chartMode, setChartMode] = useState(canManageExpenses ? 'cashflow' : 'volume');
  const [distMode, setDistMode] = useState('status');
  const [loading, setLoading] = useState(true);

  const [ordersDash, setOrdersDash] = useState(null);
  const [earningsDash, setEarningsDash] = useState(null);
  const [recentOrders, setRecentOrders] = useState([]);
  const [products, setProducts] = useState([]);
  const [productThumbs, setProductThumbs] = useState({});

  useEffect(() => {
    setChartMode((prev) => {
      if (!canManageExpenses && prev === 'cashflow') return 'volume';
      return prev;
    });
  }, [canManageExpenses]);

  const dateRange = useMemo(() => {
    const days = PRESETS.find((p) => p.id === preset)?.days || 30;
    const to = todayInTz(tz);
    const from = ymdShift(to, -(days - 1));
    return { from, to, days };
  }, [preset, tz]);

  const loadOverview = useCallback(async () => {
    if (!business?.id) return;
    setLoading(true);
    try {
      const q = { from: dateRange.from, to: dateRange.to };
      const [ordDashRes, earnDashRes, ordListRes, prodListRes] = await Promise.all([
        request('dashboards/orders', { query: q }).catch(() => null),
        canManageExpenses ? request('dashboards/earnings', { query: q }).catch(() => null) : Promise.resolve(null),
        request('orders', { query: { limit: 30 } }).catch(() => ({ data: [] })),
        request('catalog/products', { query: { limit: 100 } }).catch(() => ({ data: [] })),
      ]);

      setOrdersDash(ordDashRes?.data || null);
      setEarningsDash(earnDashRes?.data || null);
      setRecentOrders(ordListRes?.data || []);
      const prodRows = prodListRes?.data || [];
      setProducts(prodRows);

      const keys = prodRows.map((p) => p.image_s3_key).filter(Boolean).slice(0, 40);
      if (keys.length && token) {
        fetchPresignedViews(keys, { token, businessId: business.id })
          .then((urls) => setProductThumbs(urls))
          .catch(() => {});
      } else {
        setProductThumbs({});
      }
    } finally {
      setLoading(false);
    }
  }, [business?.id, dateRange.from, dateRange.to, canManageExpenses, request, token]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview, refreshSignal]);

  const productStats = useMemo(() => {
    let tracked = 0;
    let lowStock = 0;
    let outOfStock = 0;
    let missingCost = 0;
    let stockUnits = 0;

    for (const p of products) {
      if (p.default_cost_price == null || p.default_cost_price === '') missingCost += 1;
      if (p.track_inventory) {
        tracked += 1;
        const qty = Number(p.current_stock || 0);
        const thresh = Number(p.low_stock_threshold || 0);
        stockUnits += Math.max(0, qty);
        if (qty <= 0) outOfStock += 1;
        else if (qty <= thresh) lowStock += 1;
      }
    }

    const sorted = [...products].sort((a, b) => {
      const score = (p) => {
        if (!p.track_inventory) return 3;
        const q = Number(p.current_stock || 0);
        const th = Number(p.low_stock_threshold || 0);
        if (q <= 0) return 0;
        if (q <= th) return 1;
        return 2;
      };
      return score(a) - score(b);
    });

    return {
      total: products.length,
      tracked,
      lowStock,
      outOfStock,
      alerts: lowStock + outOfStock,
      missingCost,
      stockUnits,
      featured: sorted.slice(0, 6),
    };
  }, [products]);

  const orderFlowStats = useMemo(() => {
    const chips = ordersDash?.status_chips || [];
    const byStatus = Object.fromEntries(chips.map((c) => [c.status, c]));
    const completed = byStatus.COMPLETED || { count: 0, amount: '0.0000' };
    const pending = byStatus.PENDING || { count: 0, amount: '0.0000' };
    const cancelled = byStatus.CANCELLED || { count: 0, amount: '0.0000' };

    const pendingApprovals = recentOrders.filter((o) => o.payment_approval_status === 'PENDING_APPROVAL').length;
    const methodMap = new Map();
    for (const o of recentOrders) {
      if (o.transaction_status === 'CANCELLED') continue;
      const m = o.payment_method || 'OTHER';
      const curr = methodMap.get(m) || { count: 0, amount: 0 };
      curr.count += 1;
      curr.amount += Number(o.amount || 0);
      methodMap.set(m, curr);
    }
    const paymentChannels = [...methodMap.entries()]
      .map(([method, info]) => ({
        id: method,
        label: formatLabel(method),
        value: info.amount,
        sub: `${info.count} order${info.count === 1 ? '' : 's'}`,
        displayValue: formatMoney(info.amount, currency),
        color: METHOD_COLORS[method] || '#94a3b8',
      }))
      .sort((a, b) => b.value - a.value);

    const statusRing = ['COMPLETED', 'PENDING', 'CANCELLED'].map((st) => ({
      id: st,
      label: formatLabel(st),
      value: Number(byStatus[st]?.count || 0),
      sub: formatMoney(byStatus[st]?.amount || 0, currency),
      displayValue: `${byStatus[st]?.count || 0} orders`,
      color: STATUS_COLORS[st],
    }));

    return {
      completed,
      pending,
      cancelled,
      pendingApprovals,
      paymentChannels,
      statusRing,
      totalOrders: ordersDash?.kpis?.order_count?.current ?? recentOrders.length,
    };
  }, [ordersDash, recentOrders, currency]);

  const firstName = user?.name?.split(' ')[0] || 'there';

  return (
    <div className="space-y-6">
      {/* Executive Greeting & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-neutral-800 bg-neutral-950">
            {logoUrl ? (
              <img src={logoUrl} alt={business?.display_name || 'Business'} className="h-full w-full object-cover" />
            ) : (
              <span className="text-xl font-black text-saffron">{business?.display_name?.[0]?.toUpperCase() || 'K'}</span>
            )}
          </div>
          <div>
            <p className="text-xs font-bold uppercase tracking-[.2em] text-saffron">Overview · Command Centre</p>
            <h1 className="text-2xl font-extrabold sm:text-3xl">Good to see you, {firstName}.</h1>
            <p className="mt-0.5 text-xs text-neutral-400">
              {business?.display_name} · {dateRange.from} to {dateRange.to} ({tz})
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-xl border border-neutral-800 bg-neutral-950 p-1">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPreset(p.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  preset === p.id ? 'bg-saffron text-black' : 'text-neutral-400 hover:text-white'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
          {canWriteOrders && (
            <button type="button" className="btn px-4 py-2 text-xs" onClick={() => onNavigate('orders', true)}>
              ＋ New order
            </button>
          )}
          {canManageExpenses && (
            <button type="button" className="btn-secondary px-4 py-2 text-xs" onClick={() => onNavigate('expenses', true)}>
              ＋ Expense
            </button>
          )}
        </div>
      </div>

      {/* Primary KPI Row */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => onNavigate(canManageExpenses ? 'dashboard-earnings' : 'dashboard-orders')}
          className="panel p-5 text-left transition hover:border-saffron/50"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-neutral-400">
              {canManageExpenses ? `Revenue (${preset.toUpperCase()})` : `Order Value (${preset.toUpperCase()})`}
            </span>
            <span className="text-lg text-saffron">◈</span>
          </div>
          <p className="mt-3 text-2xl font-extrabold text-white">
            {loading && !ordersDash
              ? '…'
              : formatMoney(
                  canManageExpenses
                    ? (earningsDash?.kpis?.revenue?.current ?? ordersDash?.kpis?.order_value?.current ?? 0)
                    : (ordersDash?.kpis?.order_value?.current ?? 0),
                  currency
                )}
          </p>
          <div className="mt-2">
            <DeltaBadge
              pct={canManageExpenses ? earningsDash?.kpis?.revenue?.pct_change : ordersDash?.kpis?.order_value?.pct_change}
            />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('orders')}
          className="panel p-5 text-left transition hover:border-saffron/50"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-neutral-400">Orders &amp; Average Ticket</span>
            <span className="text-lg text-sky-400">🧾</span>
          </div>
          <p className="mt-3 text-2xl font-extrabold text-white">
            {orderFlowStats.totalOrders}
            <span className="ml-2 text-sm font-semibold text-neutral-400">
              ({orderFlowStats.completed.count} completed)
            </span>
          </p>
          <p className="mt-2 text-xs text-neutral-400">
            Avg ticket: <strong className="text-white">{formatMoney(ordersDash?.kpis?.average_order_value || 0, currency)}</strong>
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('product-insights')}
          className="panel p-5 text-left transition hover:border-saffron/50"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-neutral-400">Products &amp; Stock Pulse</span>
            <span className="text-lg text-amber-400">▤</span>
          </div>
          <p className="mt-3 text-2xl font-extrabold text-white">
            {productStats.total} <span className="text-sm font-semibold text-neutral-400">active SKUs</span>
          </p>
          <p className="mt-2 text-xs">
            {productStats.alerts > 0 ? (
              <span className="font-semibold text-amber-400">
                ⚠ {productStats.outOfStock} out · {productStats.lowStock} low stock
              </span>
            ) : (
              <span className="text-emerald-400">✓ All tracked stock healthy</span>
            )}
          </p>
        </button>

        {canManageExpenses ? (
          <button
            type="button"
            onClick={() => onNavigate('dashboard-earnings')}
            className="panel p-5 text-left transition hover:border-saffron/50"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-neutral-400">Est. Operating Earnings</span>
              <span className="text-lg text-emerald-400">📈</span>
            </div>
            <p className="mt-3 text-2xl font-extrabold text-white">
              {formatMoney(earningsDash?.kpis?.estimated_operating_earnings?.current || 0, currency)}
            </p>
            <div className="mt-2 flex items-center justify-between gap-2">
              <DeltaBadge pct={earningsDash?.kpis?.estimated_operating_earnings?.pct_change} />
              {earningsDash?.estimate_notice?.is_incomplete && (
                <span className="text-[11px] text-amber-400">Partial cost</span>
              )}
            </div>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onNavigate('orders')}
            className="panel p-5 text-left transition hover:border-saffron/50"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-neutral-400">Paid vs Unpaid</span>
              <span className="text-lg text-emerald-400">▣</span>
            </div>
            <p className="mt-3 text-2xl font-extrabold text-emerald-300">
              {formatMoney(ordersDash?.kpis?.paid_value || 0, currency)}
            </p>
            <p className="mt-2 text-xs text-neutral-400">
              Unpaid: <strong className="text-amber-300">{formatMoney(ordersDash?.kpis?.unpaid_value || 0, currency)}</strong>
            </p>
          </button>
        )}
      </div>

      {/* Live Business Dataflow Pipeline */}
      <section className="panel p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-white">Live Business Dataflow</h2>
            <p className="text-xs text-neutral-500">
              Follow how inventory turns into orders, payment verification, and net revenue — click any stage to drill down.
            </p>
          </div>
          <span className="rounded-full border border-neutral-800 bg-neutral-950 px-3 py-1 text-[11px] font-semibold text-neutral-400">
            Interactive pipeline
          </span>
        </div>

        <div className="grid gap-3 md:grid-cols-4 xl:grid-cols-5">
          {[
            {
              step: '01 · CATALOGUE',
              title: 'Products & Stock',
              metric: `${productStats.total} SKUs`,
              detail: productStats.alerts > 0 ? `${productStats.alerts} need restock` : `${productStats.tracked} tracked items`,
              tone: productStats.alerts > 0 ? 'border-amber-800/70' : 'border-neutral-800',
              accent: 'text-amber-300',
              onClick: () => onNavigate('product-insights'),
            },
            {
              step: '02 · CHECKOUT',
              title: 'Orders Placed',
              metric: `${orderFlowStats.totalOrders} Orders`,
              detail: formatMoney(ordersDash?.kpis?.order_value?.current || 0, currency),
              tone: 'border-neutral-800',
              accent: 'text-sky-300',
              onClick: () => onNavigate('orders'),
            },
            {
              step: '03 · VERIFICATION',
              title: 'Pending & Proofs',
              metric: `${orderFlowStats.pending.count} Pending`,
              detail: orderFlowStats.pendingApprovals > 0
                ? `${orderFlowStats.pendingApprovals} wallet proofs waiting`
                : formatMoney(orderFlowStats.pending.amount, currency),
              tone: orderFlowStats.pendingApprovals > 0 ? 'border-saffron/60' : 'border-neutral-800',
              accent: 'text-saffron',
              onClick: () => onDrillDown(
                'orders',
                orderFlowStats.pendingApprovals > 0
                  ? { payment_approval_status: 'PENDING_APPROVAL' }
                  : { status: 'PENDING' }
              ),
            },
            {
              step: '04 · FULFILLED',
              title: 'Completed Sales',
              metric: `${orderFlowStats.completed.count} Settled`,
              detail: formatMoney(orderFlowStats.completed.amount, currency),
              tone: 'border-emerald-900/60',
              accent: 'text-emerald-300',
              onClick: () => onDrillDown('orders', { status: 'COMPLETED' }),
            },
            ...(canManageExpenses
              ? [{
                  step: '05 · MARGIN FLOW',
                  title: 'Net Operating',
                  metric: formatMoney(earningsDash?.kpis?.estimated_operating_earnings?.current || 0, currency),
                  detail: `After ${formatMoney(earningsDash?.kpis?.cost_total?.current || 0, currency)} COGS & ${formatMoney(earningsDash?.kpis?.expenses?.current || 0, currency)} spend`,
                  tone: 'border-neutral-800',
                  accent: 'text-white',
                  onClick: () => onNavigate('dashboard-earnings'),
                }]
              : [{
                  step: '05 · COLLECTION',
                  title: 'Paid Receipts',
                  metric: formatMoney(ordersDash?.kpis?.paid_value || 0, currency),
                  detail: `${formatMoney(ordersDash?.kpis?.unpaid_value || 0, currency)} open balance`,
                  tone: 'border-neutral-800',
                  accent: 'text-white',
                  onClick: () => onNavigate('dashboard-orders'),
                }]),
          ].map((node, idx, arr) => (
            <div key={node.step} className="relative flex items-stretch gap-2">
              <button
                type="button"
                onClick={node.onClick}
                className={`flex-1 rounded-2xl border ${node.tone} bg-neutral-950 p-4 text-left transition hover:border-saffron/70 hover:bg-neutral-900/70`}
              >
                <p className="text-[10px] font-bold tracking-[.16em] text-neutral-500">{node.step}</p>
                <p className="mt-1 text-sm font-bold text-white">{node.title}</p>
                <p className={`mt-2 text-lg font-extrabold ${node.accent}`}>{node.metric}</p>
                <p className="mt-1 text-[11px] text-neutral-400">{node.detail}</p>
              </button>
              {idx < arr.length - 1 && (
                <span className="hidden items-center text-sm font-bold text-neutral-600 xl:flex">→</span>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Chart Patterns Section */}
      <div className="grid gap-4 xl:grid-cols-[1.45fr_1fr]">
        <section className="panel p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-white">
                {chartMode === 'cashflow'
                  ? 'Revenue, Cost & Expense Flow'
                  : chartMode === 'volume'
                    ? 'Daily Order Volume'
                    : 'Daily Sales Value Trend'}
              </h2>
              <p className="text-xs text-neutral-500">Hover points to inspect; click a day to drill into source records.</p>
            </div>
            <div className="flex flex-wrap gap-1.5 rounded-xl border border-neutral-800 bg-neutral-950 p-1">
              {canManageExpenses && (
                <button
                  type="button"
                  onClick={() => setChartMode('cashflow')}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                    chartMode === 'cashflow' ? 'bg-saffron text-black' : 'text-neutral-400 hover:text-white'
                  }`}
                >
                  Cashflow
                </button>
              )}
              <button
                type="button"
                onClick={() => setChartMode('volume')}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                  chartMode === 'volume' ? 'bg-saffron text-black' : 'text-neutral-400 hover:text-white'
                }`}
              >
                Order bars
              </button>
              <button
                type="button"
                onClick={() => setChartMode('value')}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                  chartMode === 'value' ? 'bg-saffron text-black' : 'text-neutral-400 hover:text-white'
                }`}
              >
                Value line
              </button>
            </div>
          </div>

          {chartMode === 'cashflow' && canManageExpenses ? (
            <MultiLineAreaChart
              data={earningsDash?.daily || []}
              currency={currency}
              onSelectDay={(day) => onDrillDown('transactions', { from: day, to: day })}
            />
          ) : chartMode === 'volume' ? (
            <BarSeriesChart
              data={ordersDash?.daily || []}
              currency={currency}
              onSelectDay={(day) => onDrillDown('orders', { from: day, to: day })}
            />
          ) : (
            <LineSeriesChart
              data={ordersDash?.daily || []}
              valueKey="order_value"
              countKey="order_count"
              label="Sales value"
              currency={currency}
              onSelectDay={(day) => onDrillDown('orders', { from: day, to: day })}
            />
          )}
        </section>

        <section className="panel p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-white">
                {distMode === 'status' ? 'Order Status Pattern' : 'Payment Channel Mix'}
              </h2>
              <p className="text-xs text-neutral-500">
                {distMode === 'status' ? 'Share of completed, pending, and cancelled orders' : 'Recent order volume by payment method'}
              </p>
            </div>
            <div className="flex rounded-xl border border-neutral-800 bg-neutral-950 p-1">
              <button
                type="button"
                onClick={() => setDistMode('status')}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                  distMode === 'status' ? 'bg-saffron text-black' : 'text-neutral-400 hover:text-white'
                }`}
              >
                Status
              </button>
              <button
                type="button"
                onClick={() => setDistMode('channels')}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                  distMode === 'channels' ? 'bg-saffron text-black' : 'text-neutral-400 hover:text-white'
                }`}
              >
                Channels
              </button>
            </div>
          </div>

          {distMode === 'status' ? (
            <RingBreakdownChart
              items={orderFlowStats.statusRing}
              centerLabel="Total orders"
              centerValue={String(orderFlowStats.totalOrders)}
              emptyText="No orders recorded in this period yet."
              onSelectItem={(item) => onDrillDown('orders', { status: item.id })}
            />
          ) : (
            <HorizontalBarPattern
              items={orderFlowStats.paymentChannels}
              emptyText="No recent orders to break down by payment channel."
              onSelectItem={() => onNavigate('orders')}
            />
          )}
        </section>
      </div>

      {/* Products & Orders Operational Snapshots */}
      <div className="grid gap-4 xl:grid-cols-2">
        {/* Products Snapshot */}
        <section className="panel overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-800 px-5 py-4">
            <div>
              <h2 className="font-bold text-white">Products &amp; Stock Watchlist</h2>
              <p className="text-xs text-neutral-500">
                {productStats.total} products · {productStats.missingCost} missing cost price
              </p>
            </div>
            <div className="flex gap-3 text-xs font-semibold">
              <button type="button" className="text-saffron hover:underline" onClick={() => onNavigate('product-insights')}>
                Product insights →
              </button>
              <button type="button" className="text-neutral-400 hover:text-white" onClick={() => onNavigate('products')}>
                Manage →
              </button>
            </div>
          </div>

          {productStats.featured.length === 0 ? (
            <div className="p-8 text-center text-sm text-neutral-500">
              No products added yet. <button type="button" className="text-saffron hover:underline" onClick={() => onNavigate('products')}>Add your first product</button>
            </div>
          ) : (
            <div className="divide-y divide-neutral-900">
              {productStats.featured.map((p) => {
                const thumb = p.image_s3_key ? productThumbs[p.image_s3_key] : null;
                const tracked = Boolean(p.track_inventory);
                const qty = Number(p.current_stock || 0);
                const thresh = Number(p.low_stock_threshold || 0);
                const out = tracked && qty <= 0;
                const low = tracked && qty > 0 && qty <= thresh;
                const barMax = Math.max(thresh * 2, qty, 10);
                const fillPct = tracked ? Math.max(0, Math.min(100, (qty / barMax) * 100)) : 100;

                return (
                  <div key={p.id} className="flex items-center justify-between gap-4 px-5 py-3.5">
                    <div className="flex min-w-0 items-center gap-3">
                      {thumb ? (
                        <img src={thumb} alt={p.name} className="h-10 w-10 shrink-0 rounded-xl border border-neutral-800 object-cover" />
                      ) : (
                        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-neutral-800 bg-neutral-950 text-xs text-neutral-500">▤</span>
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-white">{p.name}</p>
                        <p className="text-xs text-neutral-500">
                          {p.sku} · {formatMoney(p.default_selling_price, currency)}
                        </p>
                      </div>
                    </div>

                    <div className="w-36 shrink-0 text-right">
                      {tracked ? (
                        <>
                          <div className="flex items-center justify-end gap-2 text-xs font-bold">
                            <span className={out ? 'text-red-400' : low ? 'text-amber-400' : 'text-emerald-400'}>
                              {p.current_stock}
                            </span>
                            <span className={`rounded-full px-2 py-0.5 text-[10px] ${
                              out ? 'bg-red-950/60 text-red-300' : low ? 'bg-amber-950/60 text-amber-300' : 'bg-emerald-950/50 text-emerald-300'
                            }`}>
                              {out ? 'Out' : low ? 'Low' : 'Healthy'}
                            </span>
                          </div>
                          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-neutral-900">
                            <div
                              className={`h-full rounded-full ${out ? 'bg-red-500' : low ? 'bg-amber-400' : 'bg-emerald-400'}`}
                              style={{ width: `${fillPct}%` }}
                            />
                          </div>
                        </>
                      ) : (
                        <span className="rounded-full border border-neutral-800 px-2.5 py-0.5 text-[11px] text-neutral-400">
                          Untracked
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Recent Orders Stream */}
        <section className="panel overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-800 px-5 py-4">
            <div>
              <h2 className="font-bold text-white">Recent Orders</h2>
              <p className="text-xs text-neutral-500">
                Latest sales orders &amp; payment verification activity
              </p>
            </div>
            <div className="flex gap-3 text-xs font-semibold">
              <button type="button" className="text-saffron hover:underline" onClick={() => onNavigate('dashboard-orders')}>
                Orders insights →
              </button>
              <button type="button" className="text-neutral-400 hover:text-white" onClick={() => onNavigate('orders')}>
                View all →
              </button>
            </div>
          </div>

          {recentOrders.length === 0 ? (
            <div className="p-8 text-center text-sm text-neutral-500">
              No orders recorded yet. {canWriteOrders && <button type="button" className="text-saffron hover:underline" onClick={() => onNavigate('orders', true)}>Create first order</button>}
            </div>
          ) : (
            <div className="divide-y divide-neutral-900">
              {recentOrders.slice(0, 6).map((o) => {
                const stBadge = STATUS_BADGE[o.transaction_status] || 'border-neutral-700 bg-neutral-900 text-neutral-300';
                const apBadge = APPROVAL_BADGE[o.payment_approval_status] || '';
                const itemCount = Array.isArray(o.items) ? o.items.length : 0;
                return (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => onNavigate('orders')}
                    className="flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left transition hover:bg-neutral-900/40"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-saffron">{o.reference_no || o.id.slice(0, 8)}</span>
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${stBadge}`}>
                          {formatLabel(o.transaction_status)}
                        </span>
                        {o.payment_approval_status && o.payment_approval_status !== 'NOT_REQUIRED' && (
                          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${apBadge}`}>
                            {formatLabel(o.payment_approval_status)}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 truncate text-xs text-neutral-400">
                        {o.customer_name || 'Walk-in customer'} · {itemCount} item{itemCount === 1 ? '' : 's'} · {formatLabel(o.payment_method)}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-sm font-bold text-white">{formatMoney(o.amount, currency)}</p>
                      <p className="text-[11px] text-neutral-500">{formatLabel(o.payment_status)}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
