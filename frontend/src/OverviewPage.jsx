import { useCallback, useEffect, useMemo, useState } from 'react';
import { LineSeriesChart } from './DashboardCharts';
import { Card, Empty, LinkBtn, Seg, StatCard } from './ui';
import { APPROVAL_BADGE, STATUS_BADGE, formatLabel, formatMoney, todayInTz, ymdShift } from './txUtils';

const PRESETS = [
  { id: '7', label: '7D', days: 7 },
  { id: '30', label: '30D', days: 30 },
];

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

/**
 * Lightweight home screen. It only makes four small requests
 * (orders summary, recent orders, pending approvals, low stock).
 * All heavy analytics live in AnalyticsPage.
 */
export default function OverviewPage({
  request,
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

  const [preset, setPreset] = useState('7');
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState(null);
  const [recent, setRecent] = useState([]);
  const [approvals, setApprovals] = useState({ count: 0, more: false });
  const [lowStock, setLowStock] = useState({ rows: [], more: false });

  const range = useMemo(() => {
    const days = PRESETS.find((p) => p.id === preset)?.days || 7;
    const to = todayInTz(tz);
    return { from: ymdShift(to, -(days - 1)), to };
  }, [preset, tz]);

  const load = useCallback(async () => {
    if (!business?.id) return;
    setLoading(true);
    try {
      const [dash, list, pend, low] = await Promise.all([
        request('dashboards/orders', { query: range }).catch(() => null),
        request('orders', { query: { limit: 6 } }).catch(() => ({ data: [] })),
        request('orders', { query: { limit: 5, status: 'PENDING', payment_approval_status: 'PENDING_APPROVAL' } }).catch(() => ({ data: [] })),
        request('catalog/products', { query: { limit: 5, low_stock: 'true' } }).catch(() => ({ data: [] })),
      ]);
      setSummary(dash?.data || null);
      setRecent(list?.data || []);
      setApprovals({ count: (pend?.data || []).length, more: Boolean(pend?.page?.hasMore) });
      setLowStock({ rows: low?.data || [], more: Boolean(low?.page?.hasMore) });
    } finally {
      setLoading(false);
    }
  }, [business?.id, range, request]);

  useEffect(() => { load(); }, [load, refreshSignal]);

  const k = summary?.kpis;
  const daily = summary?.daily || [];
  const chips = Object.fromEntries((summary?.status_chips || []).map((c) => [c.status, c]));
  const pendingOrders = Number(chips.PENDING?.count || 0);
  const unpaid = Number(k?.unpaid_value || 0);
  const firstName = user?.name?.split(' ')[0] || 'there';
  const spark = (key) => daily.map((d) => Number(d[key] || 0));

  const attention = [
    approvals.count > 0 && {
      id: 'approvals', tone: 'amber', icon: '▣',
      title: `${approvals.count}${approvals.more ? '+' : ''} payment${approvals.count === 1 ? '' : 's'} to verify`,
      onClick: () => onDrillDown('orders', { status: 'PENDING', payment_approval_status: 'PENDING_APPROVAL' }),
    },
    pendingOrders > 0 && {
      id: 'pending', tone: 'sky', icon: '◷',
      title: `${pendingOrders} pending order${pendingOrders === 1 ? '' : 's'}`,
      onClick: () => onDrillDown('orders', { status: 'PENDING' }),
    },
    unpaid > 0 && {
      id: 'unpaid', tone: 'red', icon: '₨',
      title: `${formatMoney(unpaid, currency)} to collect`,
      onClick: () => onDrillDown('orders', { payment_status: 'UNPAID' }),
    },
    lowStock.rows.length > 0 && {
      id: 'stock', tone: 'amber', icon: '▤',
      title: `${lowStock.rows.length}${lowStock.more ? '+' : ''} item${lowStock.rows.length === 1 ? '' : 's'} low on stock`,
      onClick: () => onNavigate('products'),
    },
  ].filter(Boolean);

  const TONES = {
    amber: 'border-amber-900/60 text-amber-300',
    sky: 'border-sky-900/60 text-sky-300',
    red: 'border-red-900/60 text-red-300',
  };

  return (
    <div className="dashboard-page space-y-7 fade-in">
      {/* Hero */}
      <section className="dashboard-hero flex flex-wrap items-center justify-between gap-5 rounded-3xl border border-neutral-800 p-6 sm:p-8">
        <div className="flex items-center gap-4">
          <div className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-2xl border border-saffron/30 bg-black shadow-[0_0_30px_-8px_rgba(255,153,0,.6)]">
            {logoUrl ? (
              <img src={logoUrl} alt={business?.display_name || 'Business'} className="h-full w-full object-cover" />
            ) : (
              <span className="text-2xl font-black text-saffron">{business?.display_name?.[0]?.toUpperCase() || 'K'}</span>
            )}
          </div>
          <div>
            <h1 className="text-2xl font-extrabold sm:text-3xl">{greeting()}, {firstName}</h1>
            <p className="mt-0.5 text-sm text-neutral-400">{business?.display_name}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Seg options={PRESETS.map(({ id, label }) => ({ id, label }))} value={preset} onChange={setPreset} />
          {canWriteOrders && <button type="button" className="btn !px-4 !py-2 text-xs" onClick={() => onNavigate('orders', true)}>＋ New order</button>}
          {canManageExpenses && <button type="button" className="btn-secondary !px-4 !py-2 text-xs" onClick={() => onNavigate('expenses', true)}>＋ Expense</button>}
        </div>
      </section>

      {/* KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard hero label="Sales" icon="◈" value={loading && !summary ? '…' : formatMoney(k?.order_value?.current ?? 0, currency)} pct={k?.order_value?.pct_change} spark={spark('order_value')} onClick={() => onNavigate('analytics')} />
        <StatCard label="Orders" icon="🧾" color="#38bdf8" value={loading && !summary ? '…' : String(k?.order_count?.current ?? 0)} pct={k?.order_count?.pct_change} spark={spark('order_count')} onClick={() => onNavigate('orders')} />
        <StatCard label="Avg order" icon="◔" color="#a78bfa" value={loading && !summary ? '…' : formatMoney(k?.average_order_value ?? 0, currency)} sub="per order" />
        <StatCard label="Collected" icon="▣" color="#34d399" value={loading && !summary ? '…' : formatMoney(k?.paid_value ?? 0, currency)} sub={unpaid > 0 ? `${formatMoney(unpaid, currency)} open` : 'All paid'} />
      </div>

      {/* Chart + attention */}
      <div className="grid gap-5 2xl:grid-cols-[minmax(0,1.65fr)_minmax(300px,1fr)]">
        <Card title="Sales trend" action={<LinkBtn onClick={() => onNavigate('analytics')}>Full analytics →</LinkBtn>}>
          <LineSeriesChart
            data={daily}
            valueKey="order_value"
            countKey="order_count"
            label="Sales"
            currency={currency}
            onSelectDay={(day) => onDrillDown('orders', { from: day, to: day })}
          />
        </Card>

        <Card title="Needs attention">
          {attention.length === 0 ? (
            <Empty>✓ You&apos;re all caught up</Empty>
          ) : (
            <ul className="space-y-2">
              {attention.map((a) => (
                <li key={a.id}>
                  <button type="button" onClick={a.onClick} className={`flex w-full items-center gap-3 rounded-xl border bg-neutral-950 px-3.5 py-3 text-left transition hover:bg-neutral-900 ${TONES[a.tone]}`}>
                    <span className="w-5 text-center text-base">{a.icon}</span>
                    <span className="flex-1 text-sm font-semibold text-white">{a.title}</span>
                    <span className="text-neutral-600">→</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {/* Recent orders + stock */}
      <div className="grid gap-5 2xl:grid-cols-[minmax(0,1.65fr)_minmax(300px,1fr)]">
        <Card pad={false} title="Recent orders" action={<LinkBtn onClick={() => onNavigate('orders')}>View all →</LinkBtn>}>
          {recent.length === 0 ? (
            <Empty>
              No orders yet.{' '}
              {canWriteOrders && <button type="button" className="text-saffron hover:underline" onClick={() => onNavigate('orders', true)}>Create the first one</button>}
            </Empty>
          ) : (
            <div className="divide-y divide-neutral-900">
              {recent.map((o) => (
                <button key={o.id} type="button" onClick={() => onNavigate('orders')} className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left transition hover:bg-neutral-900/40">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-saffron">{o.reference_no || o.id.slice(0, 8)}</span>
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${STATUS_BADGE[o.transaction_status] || ''}`}>{formatLabel(o.transaction_status)}</span>
                      {o.payment_approval_status === 'PENDING_APPROVAL' && (
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${APPROVAL_BADGE.PENDING_APPROVAL}`}>Verify</span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-xs text-neutral-500">{o.customer_name || 'Walk-in'} · {formatLabel(o.payment_method)}</p>
                  </div>
                  <span className="shrink-0 text-sm font-bold text-white">{formatMoney(o.amount, currency)}</span>
                </button>
              ))}
            </div>
          )}
        </Card>

        <Card pad={false} title="Low stock" action={<LinkBtn onClick={() => onNavigate('products')}>Catalog →</LinkBtn>}>
          {lowStock.rows.length === 0 ? (
            <Empty>✓ Stock levels look good</Empty>
          ) : (
            <div className="divide-y divide-neutral-900">
              {lowStock.rows.map((p) => {
                const qty = Number(p.current_stock || 0);
                const out = qty <= 0;
                const pct = Math.max(4, Math.min(100, (qty / Math.max(Number(p.low_stock_threshold || 0) * 2, 1)) * 100));
                return (
                  <div key={p.id} className="px-5 py-3">
                    <div className="flex items-center justify-between gap-3">
                      <span className="truncate text-sm font-semibold text-white">{p.name}</span>
                      <span className={`shrink-0 text-xs font-bold ${out ? 'text-red-400' : 'text-amber-400'}`}>{out ? 'Out' : p.current_stock}</span>
                    </div>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-neutral-900">
                      <div className={`h-full rounded-full ${out ? 'bg-red-500' : 'bg-amber-400'}`} style={{ width: `${out ? 4 : pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
