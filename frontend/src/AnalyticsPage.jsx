import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchPresignedViews } from './api';
import {
  BarSeriesChart,
  DoughnutChart,
  HorizontalBarPattern,
  LineSeriesChart,
  MultiLineAreaChart,
  RingBreakdownChart,
  WalletDistributionChart,
  WalletReceiptsBarChart,
} from './DashboardCharts';
import { Card, Empty, LinkBtn, Seg, Spinner, StatCard } from './ui';
import { formatLabel, formatMoney, todayInputDate, ymdShift } from './txUtils';

const PRESETS = [
  { id: '7', label: '7D', days: 7 },
  { id: '30', label: '30D', days: 30 },
  { id: '90', label: '90D', days: 90 },
  { id: 'mtd', label: 'This month', days: 0 },
];

const STATUS_COLORS = { COMPLETED: '#34d399', PENDING: '#ff9900', CANCELLED: '#f87171' };

export default function AnalyticsPage({ request, token, business, onDrillDown, onNavigate, onError, onNotice }) {
  const role = business?.my_role;
  const canViewFinance = ['OWNER', 'MANAGER'].includes(role);
  const canViewWallets = canViewFinance || Boolean(business?.my_can_approve_payments);
  const branchRestricted = business?.my_branch_id;
  const currency = business?.default_currency || 'PKR';
  const tz = business?.timezone || 'Asia/Karachi';

  const [preset, setPreset] = useState('30');
  const [branchId, setBranchId] = useState('');
  const [branches, setBranches] = useState([]);
  const [includePending, setIncludePending] = useState(false);

  const [orders, setOrders] = useState(null);
  const [earnings, setEarnings] = useState(null);
  const [spend, setSpend] = useState(null);
  const [wallets, setWallets] = useState(null);
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [proofThumbs, setProofThumbs] = useState({});
  const [loading, setLoading] = useState(true);

  const [trendMode, setTrendMode] = useState(canViewFinance ? 'cashflow' : 'orders');
  const [walletMode, setWalletMode] = useState('receipts');
  const [busyId, setBusyId] = useState('');
  const [rejectDraft, setRejectDraft] = useState(null);

  const range = useMemo(() => {
    const to = todayInputDate(tz);
    const p = PRESETS.find((x) => x.id === preset) || PRESETS[1];
    const from = p.id === 'mtd' ? `${to.slice(0, 8)}01` : ymdShift(to, -(p.days - 1));
    return { from, to };
  }, [preset, tz]);

  useEffect(() => {
    if (branchRestricted) return;
    request('business/branches', { query: { limit: 100 } })
      .then((res) => setBranches(res.data || []))
      .catch(() => {});
  }, [branchRestricted, request]);

  const load = useCallback(async () => {
    setLoading(true);
    const base = {
      from: range.from,
      to: range.to,
      branch_id: !branchRestricted && branchId ? branchId : undefined,
    };
    const safe = (promise) => promise.catch((e) => { onError?.(e.message); return null; });
    try {
      const [ord, earn, sp, wal, prod, cat] = await Promise.all([
        safe(request('dashboards/orders', { query: base })),
        canViewFinance
          ? safe(request('dashboards/earnings', { query: { ...base, status: includePending ? 'COMPLETED_AND_PENDING' : 'COMPLETED' } }))
          : Promise.resolve(null),
        canViewFinance ? safe(request('dashboards/spendings', { query: { ...base, status: 'RECORDED' } })) : Promise.resolve(null),
        canViewWallets ? safe(request('dashboards/wallets', { query: base })) : Promise.resolve(null),
        safe(request('catalog/products', { query: { limit: 100 } })),
        safe(request('catalog/categories', { query: { limit: 100 } })),
      ]);
      setOrders(ord?.data || null);
      setEarnings(earn?.data || null);
      setSpend(sp?.data || null);
      setWallets(wal?.data || null);
      setProducts(prod?.data || []);
      setCategories(cat?.data || []);

      const keys = (wal?.data?.pending_approvals || []).map((p) => p.payment_proof_s3_key).filter(Boolean);
      if (keys.length && token && business?.id) {
        fetchPresignedViews(keys, { token, businessId: business.id }).then(setProofThumbs).catch(() => {});
      } else {
        setProofThumbs({});
      }
    } finally {
      setLoading(false);
    }
  }, [range.from, range.to, branchId, branchRestricted, includePending, canViewFinance, canViewWallets, request, token, business?.id, onError]);

  useEffect(() => { load(); }, [load]);

  const drillBranch = branchRestricted || branchId || '';
  const drillRange = { from: range.from, to: range.to, branch_id: drillBranch };

  /* ── product / stock summary ── */
  const stock = useMemo(() => {
    const active = products.filter((p) => p.is_active !== false);
    const catName = Object.fromEntries(categories.map((c) => [c.id, c.name]));
    let healthy = 0; let low = 0; let out = 0; let tracked = 0; let missingCost = 0; let retail = 0;
    const attention = [];
    const catMap = new Map();
    for (const p of active) {
      if (p.default_cost_price == null || p.default_cost_price === '') missingCost += 1;
      const qty = Math.max(0, Number(p.current_stock || 0));
      const th = Number(p.low_stock_threshold || 0);
      if (p.track_inventory) {
        tracked += 1;
        retail += qty * Number(p.default_selling_price || 0);
        if (qty <= 0) { out += 1; attention.push({ ...p, level: 'out' }); }
        else if (qty <= th) { low += 1; attention.push({ ...p, level: 'low' }); }
        else healthy += 1;
      }
      const key = p.category_id || 'none';
      const entry = catMap.get(key) || { id: key, label: p.category_id ? (catName[p.category_id] || 'Category') : 'Uncategorized', value: 0 };
      entry.value += 1;
      catMap.set(key, entry);
    }
    attention.sort((a, b) => (a.level === b.level ? 0 : a.level === 'out' ? -1 : 1));
    const topValue = active
      .filter((p) => p.track_inventory)
      .map((p) => {
        const v = Math.max(0, Number(p.current_stock || 0)) * Number(p.default_selling_price || 0);
        return { id: p.id, label: p.name, sub: `${p.current_stock}`, value: v, displayValue: formatMoney(v, currency) };
      })
      .sort((a, b) => b.value - a.value)
      .slice(0, 5);
    return {
      total: active.length, tracked, healthy, low, out, missingCost, retail, attention: attention.slice(0, 5), topValue,
      health: [
        { id: 'H', label: 'Healthy', value: healthy, color: '#34d399', displayValue: `${healthy}` },
        { id: 'L', label: 'Low', value: low, color: '#ff9900', displayValue: `${low}` },
        { id: 'O', label: 'Out', value: out, color: '#f87171', displayValue: `${out}` },
      ],
    };
  }, [products, categories, currency]);

  /* ── derived order data ── */
  const statusRing = useMemo(() => {
    const byStatus = Object.fromEntries((orders?.status_chips || []).map((c) => [c.status, c]));
    return ['COMPLETED', 'PENDING', 'CANCELLED'].map((st) => ({
      id: st,
      label: formatLabel(st),
      value: Number(byStatus[st]?.count || 0),
      sub: formatMoney(byStatus[st]?.amount || 0, currency),
      displayValue: `${byStatus[st]?.count || 0}`,
      color: STATUS_COLORS[st],
    }));
  }, [orders, currency]);

  const ordersDaily = orders?.daily || [];
  const spark = (rows, key) => rows.map((r) => Number(r[key] || 0));

  /* ── wallet approvals ── */
  const approve = async (order) => {
    setBusyId(order.id);
    onError?.('');
    try {
      await request(`orders/${order.id}/approve-payment`, { method: 'POST', body: {} });
      onNotice?.(`Payment verified — ${order.reference_no} completed.`);
      await load();
    } catch (e) { onError?.(e.message); } finally { setBusyId(''); }
  };

  const reject = async (e) => {
    e.preventDefault();
    if (!rejectDraft?.order) return;
    setBusyId(rejectDraft.order.id);
    onError?.('');
    try {
      await request(`orders/${rejectDraft.order.id}/reject-payment`, { method: 'POST', body: { reason: rejectDraft.reason.trim() } });
      onNotice?.(`Payment rejected for ${rejectDraft.order.reference_no}.`);
      setRejectDraft(null);
      await load();
    } catch (err) { onError?.(err.message); } finally { setBusyId(''); }
  };

  const trendOptions = [
    ...(canViewFinance ? [{ id: 'cashflow', label: 'Cashflow' }] : []),
    { id: 'orders', label: 'Orders' },
    { id: 'value', label: 'Sales value' },
    ...(canViewFinance ? [{ id: 'spend', label: 'Spend' }] : []),
  ];

  const pending = wallets?.pending_approvals || [];
  const incomplete = earnings?.estimate_notice?.is_incomplete;
  const ek = earnings?.kpis;
  const ok = orders?.kpis;

  return (
    <section className="dashboard-page space-y-7 fade-in">
      {/* Header + filters */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[.2em] text-saffron">Analytics</p>
          <h1 className="text-2xl font-extrabold sm:text-3xl">Business performance</h1>
          <p className="mt-0.5 text-xs text-neutral-500">{range.from} → {range.to}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Seg options={PRESETS.map(({ id, label }) => ({ id, label }))} value={preset} onChange={setPreset} />
          {!branchRestricted && branches.length > 1 && (
            <select className="field !w-auto !py-2 text-xs" value={branchId} onChange={(e) => setBranchId(e.target.value)} aria-label="Branch">
              <option value="">All branches</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          )}
          {canViewFinance && (
            <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-neutral-800 bg-neutral-950 px-3 py-2 text-xs text-neutral-400">
              <input type="checkbox" className="accent-[#ff9900]" checked={includePending} onChange={(e) => setIncludePending(e.target.checked)} />
              Include pending
            </label>
          )}
          <button type="button" className="btn-secondary !px-3 !py-2 text-xs" onClick={load} aria-label="Refresh">↻</button>
        </div>
      </div>

      {loading && !orders ? <Spinner label="Crunching your numbers…" /> : (
        <>
          {/* KPI strip */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {canViewFinance ? (
              <>
                <StatCard hero label="Revenue" icon="◈" value={formatMoney(ek?.revenue?.current ?? 0, currency)} pct={ek?.revenue?.pct_change} spark={spark(earnings?.daily || [], 'revenue')} onClick={() => onDrillDown('orders', { ...drillRange, status: 'COMPLETED' })} />
                <StatCard label="Net earnings" icon="▲" color="#34d399" badge={incomplete ? 'Partial cost' : null} value={formatMoney(ek?.estimated_operating_earnings?.current ?? 0, currency)} pct={ek?.estimated_operating_earnings?.pct_change} spark={spark(earnings?.daily || [], 'estimated_operating_earnings')} />
                <StatCard label="Spend" icon="◔" color="#f87171" invert value={formatMoney(spend?.kpis?.total_spend?.current ?? 0, currency)} pct={spend?.kpis?.total_spend?.pct_change} spark={spark(spend?.daily || [], 'amount')} onClick={() => onDrillDown('expenses', { ...drillRange, status: 'RECORDED' })} />
                <StatCard label="Orders" icon="🧾" color="#38bdf8" value={String(ok?.order_count?.current ?? 0)} pct={ok?.order_count?.pct_change} sub={`Avg ${formatMoney(ok?.average_order_value ?? 0, currency)}`} spark={spark(ordersDaily, 'order_count')} onClick={() => onDrillDown('orders', drillRange)} />
              </>
            ) : (
              <>
                <StatCard hero label="Order value" icon="◈" value={formatMoney(ok?.order_value?.current ?? 0, currency)} pct={ok?.order_value?.pct_change} spark={spark(ordersDaily, 'order_value')} onClick={() => onDrillDown('orders', drillRange)} />
                <StatCard label="Orders" icon="🧾" color="#38bdf8" value={String(ok?.order_count?.current ?? 0)} pct={ok?.order_count?.pct_change} spark={spark(ordersDaily, 'order_count')} />
                <StatCard label="Avg order" icon="◔" value={formatMoney(ok?.average_order_value ?? 0, currency)} />
                <StatCard label="Unpaid" icon="▣" color="#f87171" value={formatMoney(ok?.unpaid_value ?? 0, currency)} sub={`Paid ${formatMoney(ok?.paid_value ?? 0, currency)}`} />
              </>
            )}
          </div>

          {incomplete && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-900/80 bg-[#251a0b] px-4 py-3 text-xs text-amber-200">
              <span>
                <strong className="text-saffron">Estimate is partial.</strong>{' '}
                {earnings.estimate_notice.incomplete_orders_count} order(s) include products with no cost price.
              </span>
              <LinkBtn onClick={() => onNavigate('products')}>Add costs →</LinkBtn>
            </div>
          )}

          {/* Trend + order status */}
          <div className="grid gap-5 2xl:grid-cols-[minmax(0,1.65fr)_minmax(300px,1fr)]">
            <Card
              title="Trend"
              hint="Click a point to open that day's records"
              action={<Seg options={trendOptions} value={trendOptions.some((o) => o.id === trendMode) ? trendMode : trendOptions[0].id} onChange={setTrendMode} />}
            >
              {trendMode === 'cashflow' && canViewFinance ? (
                <MultiLineAreaChart data={earnings?.daily || []} currency={currency} onSelectDay={(d) => onDrillDown('transactions', { from: d, to: d, branch_id: drillBranch })} />
              ) : trendMode === 'orders' ? (
                <BarSeriesChart data={ordersDaily} currency={currency} onSelectDay={(d) => onDrillDown('orders', { from: d, to: d, branch_id: drillBranch })} />
              ) : trendMode === 'spend' && canViewFinance ? (
                <LineSeriesChart data={spend?.daily || []} valueKey="amount" countKey="count" label="Spend" currency={currency} stroke="#f87171" onSelectDay={(d) => onDrillDown('expenses', { from: d, to: d, branch_id: drillBranch })} />
              ) : (
                <LineSeriesChart data={ordersDaily} valueKey="order_value" countKey="order_count" label="Sales value" currency={currency} onSelectDay={(d) => onDrillDown('orders', { from: d, to: d, branch_id: drillBranch })} />
              )}
            </Card>

            <Card title="Order status" action={<LinkBtn onClick={() => onDrillDown('orders', drillRange)}>All orders →</LinkBtn>}>
              <RingBreakdownChart
                items={statusRing}
                centerLabel="Orders"
                centerValue={String(ok?.order_count?.current ?? 0)}
                emptyText="No orders in this period."
                onSelectItem={(it) => onDrillDown('orders', { ...drillRange, status: it.id })}
              />
            </Card>
          </div>

          {/* Spend by category + wallets */}
          {(canViewFinance || canViewWallets) && (
            <div className={`grid gap-5 ${canViewFinance && canViewWallets ? 'xl:grid-cols-2' : ''}`}>
              {canViewFinance && (
                <Card title="Spend by category" action={<LinkBtn onClick={() => onDrillDown('expenses', { ...drillRange, status: 'RECORDED' })}>Expenses →</LinkBtn>}>
                  <DoughnutChart
                    items={spend?.by_category || []}
                    total={spend?.kpis?.total_spend?.current || '0'}
                    currency={currency}
                    onSelectCategory={(cat) => onDrillDown('expenses', { ...drillRange, category: cat, status: 'RECORDED' })}
                  />
                </Card>
              )}
              {canViewWallets && (
                <Card
                  title="Wallet receipts"
                  hint={wallets ? `${formatMoney(wallets.kpis?.total_wallet_received?.current ?? 0, currency)} verified` : undefined}
                  action={<Seg options={[{ id: 'receipts', label: 'Amounts' }, { id: 'share', label: 'Share' }]} value={walletMode} onChange={setWalletMode} />}
                >
                  {walletMode === 'receipts' ? (
                    <WalletReceiptsBarChart wallets={wallets?.by_wallet || []} currency={currency} onSelectWallet={() => onDrillDown('orders', { ...drillRange, payment_approval_status: 'APPROVED' })} />
                  ) : (
                    <WalletDistributionChart wallets={wallets?.by_wallet || []} totalReceived={wallets?.kpis?.total_wallet_received?.current || '0'} currency={currency} onSelectWallet={() => onDrillDown('orders', { ...drillRange, payment_approval_status: 'APPROVED' })} />
                  )}
                </Card>
              )}
            </div>
          )}

          {/* Payment verification queue */}
          {canViewWallets && pending.length > 0 && (
            <Card
              pad={false}
              title={`Awaiting payment verification · ${pending.length}`}
              action={<LinkBtn onClick={() => onDrillDown('orders', { payment_approval_status: 'PENDING_APPROVAL', status: 'PENDING', branch_id: drillBranch })}>Open in Orders →</LinkBtn>}
            >
              <div className="divide-y divide-neutral-900">
                {pending.map((o) => {
                  const thumb = proofThumbs[o.payment_proof_s3_key];
                  const busy = busyId === o.id;
                  return (
                    <div key={o.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                      <div className="flex min-w-0 items-center gap-3">
                        {thumb ? (
                          <a href={thumb} target="_blank" rel="noreferrer"><img src={thumb} alt="Payment proof" className="h-10 w-10 rounded-lg border border-neutral-800 object-cover" /></a>
                        ) : (
                          <span className="grid h-10 w-10 place-items-center rounded-lg border border-neutral-800 bg-neutral-950 text-xs text-neutral-600">▣</span>
                        )}
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-white">{o.reference_no} <span className="font-normal text-neutral-500">· {o.customer_name || 'Walk-in'}</span></p>
                          <p className="truncate text-xs text-neutral-500">{o.payment_account_label || formatLabel(o.payment_account_provider)}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-sm font-extrabold text-saffron">{formatMoney(o.amount, currency)}</span>
                        {wallets?.can_approve_payments && (
                          <div className="flex gap-2">
                            <button type="button" disabled={busy} onClick={() => approve(o)} className="rounded-lg border border-emerald-800 bg-emerald-950/50 px-2.5 py-1 text-xs font-bold text-emerald-300 hover:bg-emerald-900/50 disabled:opacity-50">{busy ? '…' : 'Approve'}</button>
                            <button type="button" disabled={busy} onClick={() => setRejectDraft({ order: o, reason: '' })} className="rounded-lg border border-red-900/70 bg-red-950/30 px-2.5 py-1 text-xs font-semibold text-red-300 hover:bg-red-950/60 disabled:opacity-50">Reject</button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          )}

          {/* Products & stock */}
          <div className="grid gap-4 xl:grid-cols-3">
            <Card title="Stock health" action={<LinkBtn onClick={() => onNavigate('products')}>Catalog →</LinkBtn>}>
              <RingBreakdownChart items={stock.health} centerLabel="Tracked" centerValue={String(stock.tracked)} emptyText="No tracked products yet." onSelectItem={() => onNavigate('products')} />
              <div className="mt-4 grid grid-cols-2 gap-2 text-center">
                <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-2.5">
                  <p className="text-sm font-extrabold text-saffron">{formatMoney(stock.retail, currency)}</p>
                  <p className="text-[10px] uppercase tracking-wider text-neutral-500">Stock value</p>
                </div>
                <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-2.5">
                  <p className={`text-sm font-extrabold ${stock.missingCost ? 'text-amber-400' : 'text-emerald-400'}`}>{stock.missingCost}</p>
                  <p className="text-[10px] uppercase tracking-wider text-neutral-500">No cost price</p>
                </div>
              </div>
            </Card>

            <Card title="Top stock value">
              <HorizontalBarPattern items={stock.topValue} emptyText="No tracked inventory yet." onSelectItem={() => onNavigate('products')} />
            </Card>

            <Card title="Needs restock" hint={`${stock.out} out · ${stock.low} low`}>
              {stock.attention.length === 0 ? (
                <Empty>✓ Everything is stocked</Empty>
              ) : (
                <ul className="space-y-2">
                  {stock.attention.map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-3 rounded-xl border border-neutral-800 bg-neutral-950 px-3 py-2.5">
                      <span className="truncate text-sm font-semibold text-white">{p.name}</span>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${p.level === 'out' ? 'bg-red-950/60 text-red-300' : 'bg-amber-950/60 text-amber-300'}`}>
                        {p.level === 'out' ? 'Out' : `${p.current_stock} left`}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </>
      )}

      {rejectDraft && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" onMouseDown={(e) => { if (e.target === e.currentTarget) setRejectDraft(null); }}>
          <section className="panel w-full max-w-md p-6">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-bold">Reject payment proof</h2>
              <button type="button" onClick={() => setRejectDraft(null)} className="rounded-lg px-2 py-1 text-xl text-neutral-400 hover:bg-neutral-800">×</button>
            </div>
            <p className="mb-3 text-xs text-neutral-400">{rejectDraft.order.reference_no} · {formatMoney(rejectDraft.order.amount, currency)}</p>
            <form onSubmit={reject} className="space-y-4">
              <label className="block">
                <span className="field-label">Reason *</span>
                <textarea required minLength={2} maxLength={240} rows={3} className="field" placeholder="Why is this screenshot rejected?" value={rejectDraft.reason} onChange={(e) => setRejectDraft({ ...rejectDraft, reason: e.target.value })} />
              </label>
              <div className="flex justify-end gap-2">
                <button type="button" className="btn-secondary" onClick={() => setRejectDraft(null)}>Cancel</button>
                <button className="btn" disabled={Boolean(busyId)}>Confirm reject</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}
