import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchPresignedViews } from './api';
import { HorizontalBarPattern, RingBreakdownChart } from './DashboardCharts';
import { formatMoney } from './txUtils';

export default function ProductInsightsPage({
  request,
  token,
  business,
  onNavigate,
  onError,
}) {
  const currency = business?.default_currency || 'PKR';
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [unitsById, setUnitsById] = useState({});
  const [thumbs, setThumbs] = useState({});
  const [loading, setLoading] = useState(true);
  const [filterMode, setFilterMode] = useState('ALL');
  const [selectedCategory, setSelectedCategory] = useState('');

  const load = useCallback(async () => {
    if (!business?.id) return;
    setLoading(true);
    try {
      const [prodRes, catRes, unitRes] = await Promise.all([
        request('catalog/products', { query: { limit: 100, include_inactive: 'true' } }),
        request('catalog/categories', { query: { limit: 100 } }),
        request('catalog/units', { query: { limit: 100 } }),
      ]);
      const prodRows = prodRes?.data || [];
      setProducts(prodRows);
      setCategories(catRes?.data || []);
      setUnitsById(Object.fromEntries((unitRes?.data || []).map((u) => [u.id, u])));

      const keys = prodRows.map((p) => p.image_s3_key).filter(Boolean).slice(0, 80);
      if (keys.length && token) {
        fetchPresignedViews(keys, { token, businessId: business.id })
          .then((urls) => setThumbs(urls))
          .catch(() => {});
      } else {
        setThumbs({});
      }
    } catch (err) {
      onError?.(err.message);
    } finally {
      setLoading(false);
    }
  }, [business?.id, request, token, onError]);

  useEffect(() => {
    load();
  }, [load]);

  const catNameById = useMemo(
    () => Object.fromEntries(categories.map((c) => [c.id, c.name])),
    [categories]
  );

  const analytics = useMemo(() => {
    const active = products.filter((p) => p.is_active !== false);
    let tracked = 0;
    let healthy = 0;
    let low = 0;
    let out = 0;
    let missingCost = 0;
    let retailValue = 0;
    let costValue = 0;

    const categoryMap = new Map();
    for (const p of active) {
      const price = Number(p.default_selling_price || 0);
      const cost = p.default_cost_price != null && p.default_cost_price !== '' ? Number(p.default_cost_price) : null;
      if (cost === null) missingCost += 1;

      const qty = p.track_inventory ? Math.max(0, Number(p.current_stock || 0)) : 0;
      if (p.track_inventory) {
        tracked += 1;
        retailValue += qty * price;
        if (cost !== null) costValue += qty * cost;
        const thresh = Number(p.low_stock_threshold || 0);
        if (qty <= 0) out += 1;
        else if (qty <= thresh) low += 1;
        else healthy += 1;
      }

      const cid = p.category_id || 'uncategorized';
      const cname = p.category_id ? (catNameById[p.category_id] || 'Category') : 'Uncategorized';
      const curr = categoryMap.get(cid) || { id: cid, label: cname, count: 0, stockValue: 0 };
      curr.count += 1;
      curr.stockValue += p.track_inventory ? qty * price : price;
      categoryMap.set(cid, curr);
    }

    const categorySlices = [...categoryMap.values()]
      .sort((a, b) => b.count - a.count)
      .map((c) => ({
        id: c.id,
        label: c.label,
        value: c.count,
        sub: formatMoney(c.stockValue, currency),
        displayValue: `${c.count} SKU${c.count === 1 ? '' : 's'}`,
      }));

    const topStockBars = active
      .filter((p) => p.track_inventory)
      .map((p) => {
        const val = Math.max(0, Number(p.current_stock || 0)) * Number(p.default_selling_price || 0);
        const unitCode = unitsById[p.unit_id]?.code || '';
        return {
          id: p.id,
          label: p.name,
          sub: `${p.current_stock} ${unitCode}`.trim(),
          value: val,
          displayValue: formatMoney(val, currency),
        };
      })
      .sort((a, b) => b.value - a.value)
      .slice(0, 6);

    const healthBreakdown = [
      { id: 'HEALTHY', label: 'Healthy stock', value: healthy, color: '#34d399', displayValue: `${healthy} SKUs` },
      { id: 'LOW', label: 'Low stock alert', value: low, color: '#ff9900', displayValue: `${low} SKUs` },
      { id: 'OUT', label: 'Out of stock', value: out, color: '#f87171', displayValue: `${out} SKUs` },
      { id: 'UNTRACKED', label: 'Untracked / Service', value: active.length - tracked, color: '#38bdf8', displayValue: `${active.length - tracked} SKUs` },
    ];

    return {
      total: products.length,
      activeCount: active.length,
      tracked,
      healthy,
      low,
      out,
      missingCost,
      retailValue,
      costValue,
      potentialProfit: retailValue - costValue,
      categorySlices,
      topStockBars,
      healthBreakdown,
    };
  }, [products, catNameById, unitsById, currency]);

  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      if (selectedCategory) {
        const cid = p.category_id || 'uncategorized';
        if (cid !== selectedCategory) return false;
      }
      if (filterMode === 'ACTIVE') return p.is_active !== false;
      if (filterMode === 'LOW') {
        return p.is_active !== false && p.track_inventory && Number(p.current_stock || 0) > 0 && Number(p.current_stock || 0) <= Number(p.low_stock_threshold || 0);
      }
      if (filterMode === 'OUT') {
        return p.is_active !== false && p.track_inventory && Number(p.current_stock || 0) <= 0;
      }
      if (filterMode === 'MISSING_COST') {
        return p.is_active !== false && (p.default_cost_price == null || p.default_cost_price === '');
      }
      return true;
    });
  }, [products, filterMode, selectedCategory]);

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[.18em] text-saffron">Analytics · Inventory &amp; Catalogue</p>
          <h1 className="mt-1 text-3xl font-extrabold">Product insights</h1>
          <p className="mt-2 text-sm text-neutral-400">
            Track catalogue distribution, stock valuation, profit margins, and items needing immediate restock.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-secondary text-xs" onClick={load}>
            ↻ Refresh
          </button>
          <button type="button" className="btn text-xs" onClick={() => onNavigate('products')}>
            Manage products →
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="panel p-5">
          <p className="text-xs font-semibold text-neutral-400">Active Catalogue</p>
          <p className="mt-3 text-2xl font-extrabold text-white">
            {analytics.activeCount} <span className="text-sm font-semibold text-neutral-500">/ {analytics.total} total</span>
          </p>
          <p className="mt-1 text-xs text-neutral-500">{analytics.tracked} inventory-tracked SKUs</p>
        </div>
        <div className="panel p-5">
          <p className="text-xs font-semibold text-neutral-400">Stock Retail Value</p>
          <p className="mt-3 text-2xl font-extrabold text-saffron">{formatMoney(analytics.retailValue, currency)}</p>
          <p className="mt-1 text-xs text-neutral-500">Cost basis: {formatMoney(analytics.costValue, currency)}</p>
        </div>
        <div className="panel p-5">
          <p className="text-xs font-semibold text-neutral-400">Stock Health Alerts</p>
          <p className="mt-3 text-2xl font-extrabold text-white">
            <span className={analytics.out > 0 ? 'text-red-400' : 'text-emerald-400'}>{analytics.out}</span>
            <span className="mx-1.5 text-neutral-600">/</span>
            <span className={analytics.low > 0 ? 'text-amber-400' : 'text-emerald-400'}>{analytics.low}</span>
          </p>
          <p className="mt-1 text-xs text-neutral-500">Out of stock / Low stock SKUs</p>
        </div>
        <div className="panel p-5">
          <p className="text-xs font-semibold text-neutral-400">Cost Coverage</p>
          <p className="mt-3 text-2xl font-extrabold text-white">
            {analytics.activeCount > 0
              ? `${Math.round(((analytics.activeCount - analytics.missingCost) / analytics.activeCount) * 100)}%`
              : '—'}
          </p>
          <p className="mt-1 text-xs text-neutral-500">{analytics.missingCost} active SKU(s) missing cost price</p>
        </div>
      </div>

      {/* Catalog Dataflow */}
      <div className="panel p-5">
        <h2 className="text-base font-bold text-white">Catalogue-to-Stock Dataflow</h2>
        <p className="mt-0.5 text-xs text-neutral-500">Click any stage to filter the inventory table below.</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { label: '01 · ACTIVE SKUS', value: analytics.activeCount, sub: `${categories.length} categories`, mode: 'ACTIVE', color: 'text-white' },
            { label: '02 · HEALTHY STOCK', value: analytics.healthy, sub: 'Above threshold', mode: 'ALL', color: 'text-emerald-300' },
            { label: '03 · LOW STOCK', value: analytics.low, sub: 'Needs reorder soon', mode: 'LOW', color: 'text-amber-300' },
            { label: '04 · OUT / NO COST', value: analytics.out + analytics.missingCost, sub: `${analytics.out} out · ${analytics.missingCost} no cost`, mode: analytics.out > 0 ? 'OUT' : 'MISSING_COST', color: 'text-red-300' },
          ].map((stage) => (
            <button
              key={stage.label}
              type="button"
              onClick={() => { setFilterMode(stage.mode); setSelectedCategory(''); }}
              className={`rounded-2xl border p-4 text-left transition ${
                filterMode === stage.mode && !selectedCategory
                  ? 'border-saffron bg-[#251a0b]/50'
                  : 'border-neutral-800 bg-neutral-950 hover:border-saffron/50'
              }`}
            >
              <p className="text-[10px] font-bold tracking-[.16em] text-neutral-500">{stage.label}</p>
              <p className={`mt-2 text-2xl font-extrabold ${stage.color}`}>{stage.value}</p>
              <p className="mt-1 text-xs text-neutral-400">{stage.sub}</p>
            </button>
          ))}
        </div>
      </div>

      {/* Chart Patterns */}
      <div className="grid gap-4 xl:grid-cols-2">
        <section className="panel p-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-white">Category Distribution</h2>
              <p className="text-xs text-neutral-500">Click a category slice to filter products below</p>
            </div>
            {selectedCategory && (
              <button type="button" className="text-xs text-saffron hover:underline" onClick={() => setSelectedCategory('')}>
                Clear filter
              </button>
            )}
          </div>
          <RingBreakdownChart
            items={analytics.categorySlices}
            centerLabel="Active SKUs"
            centerValue={String(analytics.activeCount)}
            emptyText="Add products to see category breakdown."
            onSelectItem={(item) => setSelectedCategory((prev) => (prev === item.id ? '' : item.id))}
          />
        </section>

        <section className="panel p-5">
          <div className="mb-4">
            <h2 className="text-base font-bold text-white">Top Products by Stock Value</h2>
            <p className="text-xs text-neutral-500">Current stock × selling price across tracked SKUs</p>
          </div>
          <HorizontalBarPattern
            items={analytics.topStockBars}
            emptyText="No tracked inventory products yet."
            onSelectItem={() => onNavigate('products')}
          />
        </section>
      </div>

      {/* Stock Health Summary Bar + Filterable Inventory Table */}
      <section className="panel overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-800 px-5 py-4">
          <div className="flex flex-wrap items-center gap-2">
            {[
              ['ALL', `All (${products.length})`],
              ['LOW', `Low stock (${analytics.low})`],
              ['OUT', `Out of stock (${analytics.out})`],
              ['MISSING_COST', `Missing cost (${analytics.missingCost})`],
            ].map(([id, lbl]) => (
              <button
                key={id}
                type="button"
                onClick={() => setFilterMode(id)}
                className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                  filterMode === id
                    ? 'border-saffron bg-[#251a0b] text-saffron'
                    : 'border-neutral-800 bg-neutral-950 text-neutral-400 hover:text-white'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
          <span className="text-xs text-neutral-500">{filteredProducts.length} shown</span>
        </div>

        {loading ? (
          <p className="p-8 text-center text-sm text-neutral-500">Loading product analytics…</p>
        ) : filteredProducts.length === 0 ? (
          <p className="p-8 text-center text-sm text-neutral-500">No products match the selected filter.</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Category</th>
                  <th>Selling Price</th>
                  <th>Cost / Margin</th>
                  <th>Stock Level</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredProducts.map((p) => {
                  const thumb = p.image_s3_key ? thumbs[p.image_s3_key] : null;
                  const unitCode = unitsById[p.unit_id]?.code || '';
                  const sell = Number(p.default_selling_price || 0);
                  const hasCost = p.default_cost_price != null && p.default_cost_price !== '';
                  const cost = hasCost ? Number(p.default_cost_price) : null;
                  const marginPct = hasCost && sell > 0 ? (((sell - cost) / sell) * 100).toFixed(1) : null;

                  const qty = Number(p.current_stock || 0);
                  const thresh = Number(p.low_stock_threshold || 0);
                  const out = p.track_inventory && qty <= 0;
                  const low = p.track_inventory && qty > 0 && qty <= thresh;

                  return (
                    <tr key={p.id}>
                      <td>
                        <div className="flex items-center gap-3">
                          {thumb ? (
                            <img src={thumb} alt={p.name} className="h-9 w-9 shrink-0 rounded-lg border border-neutral-800 object-cover" />
                          ) : (
                            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-neutral-800 bg-neutral-950 text-xs text-neutral-600">▤</span>
                          )}
                          <div>
                            <p className="font-semibold text-white">{p.name}</p>
                            <p className="font-mono text-[11px] text-neutral-500">{p.sku}</p>
                          </div>
                        </div>
                      </td>
                      <td className="text-neutral-300">{p.category_id ? (catNameById[p.category_id] || '—') : 'Uncategorized'}</td>
                      <td className="font-semibold text-white">{formatMoney(p.default_selling_price, currency)}</td>
                      <td>
                        {hasCost ? (
                          <div>
                            <span className="text-neutral-300">{formatMoney(p.default_cost_price, currency)}</span>
                            <span className={`ml-2 text-xs font-semibold ${Number(marginPct) >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                              {marginPct}%
                            </span>
                          </div>
                        ) : (
                          <span className="rounded-full bg-amber-950/60 px-2 py-0.5 text-[11px] text-amber-300">No cost</span>
                        )}
                      </td>
                      <td>
                        {p.track_inventory ? (
                          <span className={`font-semibold ${out ? 'text-red-400' : low ? 'text-amber-400' : 'text-emerald-400'}`}>
                            {p.current_stock} {unitCode}
                            {out ? ' · Out' : low ? ` · Low (≤${p.low_stock_threshold})` : ''}
                          </span>
                        ) : (
                          <span className="text-xs text-neutral-500">Not tracked</span>
                        )}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="text-xs font-semibold text-saffron hover:underline"
                          onClick={() => onNavigate('products')}
                        >
                          Open in Products →
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </section>
  );
}
