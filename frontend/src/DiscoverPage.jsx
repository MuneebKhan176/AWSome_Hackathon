import { useCallback, useEffect, useMemo, useState } from 'react';

const BUSINESS_TYPES = ['RETAIL', 'WHOLESALE', 'RETAIL_WHOLESALE', 'SERVICES', 'OTHER'];
const PAYMENT_METHODS = ['CASH', 'BANK_TRANSFER', 'MOBILE_WALLET', 'CARD', 'CREDIT', 'OTHER'];
const money = (value, currency = 'PKR') => {
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency', currency, maximumFractionDigits: 2,
    }).format(Number(value || 0));
  } catch {
    return currency + ' ' + String(value ?? 0);
  }
};
const label = (value) => String(value || '—').replaceAll('_', ' ').toLowerCase()
  .replace(/\b\w/g, (character) => character.toUpperCase());
const newKey = () => {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return 'b2b-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
};

function Status({ value }) {
  const good = value === 'PAID' || value === 'COMPLETED';
  const warning = value === 'PENDING' || value === 'UNPAID';
  return (
    <span className={'inline-flex rounded-full border px-2.5 py-1 text-[10px] font-bold ' +
      (good ? 'border-emerald-900 bg-emerald-950/40 text-emerald-300' :
        warning ? 'border-amber-900/70 bg-amber-950/30 text-amber-200' :
          'border-neutral-700 bg-neutral-900 text-neutral-400')}>
      {label(value)}
    </span>
  );
}

export default function DiscoverPage({ request, business, onError, onNotice, onOpenMessages }) {
  const [tab, setTab] = useState('discover');
  const [businesses, setBusinesses] = useState([]);
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [selected, setSelected] = useState(null);
  const [products, setProducts] = useState([]);
  const [productQuery, setProductQuery] = useState('');
  const [cart, setCart] = useState({});
  const [paymentMethod, setPaymentMethod] = useState('CASH');
  const [paymentStatus, setPaymentStatus] = useState('UNPAID');
  const [purchases, setPurchases] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [purchaseKey, setPurchaseKey] = useState(newKey());

  const loadBusinesses = useCallback(async () => {
    const businessType = typeFilter === 'SAME' ? business?.business_type : null;
    const result = await request('discover/businesses', {
      query: { q: query.trim(), business_type: businessType || undefined, limit: 36, offset: 0 },
    });
    let rows = result.data || [];
    if (typeFilter === 'OTHER') {
      rows = rows.filter((item) => item.business_type !== business?.business_type);
    }
    setBusinesses(rows);
  }, [business?.business_type, query, request, typeFilter]);

  const loadPurchases = useCallback(async () => {
    const result = await request('discover/purchases', { query: { limit: 50, offset: 0 } });
    setPurchases(result.data || []);
  }, [request]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const timer = setTimeout(() => {
      loadBusinesses()
        .catch((error) => { if (active) onError(error.message); })
        .finally(() => { if (active) setLoading(false); });
    }, query ? 220 : 0);
    return () => { active = false; clearTimeout(timer); };
  }, [loadBusinesses, onError]);

  useEffect(() => {
    if (!selected) {
      setProducts([]);
      setCart({});
      return undefined;
    }
    let active = true;
    setBusy(true);
    request('discover/businesses/' + selected.id + '/products', {
      query: { q: productQuery.trim(), limit: 48, offset: 0 },
    }).then((result) => {
      if (active) setProducts(result.data || []);
    }).catch((error) => {
      if (active) onError(error.message);
    }).finally(() => {
      if (active) setBusy(false);
    });
    return () => { active = false; };
  }, [selected, productQuery, request, onError]);

  useEffect(() => {
    if (tab !== 'purchases') return;
    loadPurchases().catch((error) => onError(error.message));
  }, [tab, loadPurchases, onError]);

  const cartLines = useMemo(() => products.filter((item) => Number(cart[item.id] || 0) > 0)
    .map((item) => ({
      ...item,
      quantity: Number(cart[item.id]),
      lineTotal: Number(item.default_selling_price) * Number(cart[item.id]),
    })), [cart, products]);
  const total = cartLines.reduce((sum, item) => sum + item.lineTotal, 0);
  const count = cartLines.reduce((sum, item) => sum + item.quantity, 0);

  const setQuantity = (product, value) => {
    if (!product.track_inventory) return;
    const available = Math.max(0, Number(product.current_stock) || 0);
    const next = Math.min(available, Math.max(0, Number(value) || 0));
    setCart((previous) => {
      const updated = { ...previous };
      if (next === 0) delete updated[product.id];
      else updated[product.id] = next;
      return updated;
    });
  };

  const openBusiness = (item) => {
    setSelected(item);
    setProductQuery('');
    setCart({});
    setTab('discover');
  };

  const startChat = async (item) => {
    if (!item?.owner_user_id) {
      onError('This business does not have an active owner account to message.');
      return;
    }
    setBusy(true);
    try {
      await request('live-chat/conversations', {
        method: 'POST',
        body: { business_id: item.id, owner_user_id: item.owner_user_id },
      });
      onNotice('Conversation ready. You can message the owner now.');
      onOpenMessages();
    } catch (error) {
      onError(error.message);
    } finally {
      setBusy(false);
    }
  };

  const buyStock = async () => {
    if (!selected || !cartLines.length) return;
    setBusy(true);
    onError('');
    try {
      const result = await request('discover/purchases', {
        method: 'POST',
        headers: { 'Idempotency-Key': purchaseKey },
        body: {
          seller_business_id: selected.id,
          items: cartLines.map((item) => ({
            product_id: item.id,
            quantity: String(item.quantity),
          })),
          payment_method: paymentMethod,
          payment_status: paymentStatus,
        },
      });
      setCart({});
      setPurchaseKey(newKey());
      onNotice('Purchase recorded as a SUPPLIES expense. Your stock and Finance spending have been updated.');
      await loadPurchases();
      setTab('purchases');
    } catch (error) {
      onError(error.message);
    } finally {
      setBusy(false);
    }
  };

  const markPurchasePaid = async (purchase) => {
    setBusy(true);
    try {
      await request('discover/purchases/' + purchase.id + '/payment', {
        method: 'POST',
        body: { payment_status: 'PAID', payment_method: purchase.payment_method || 'OTHER' },
      });
      onNotice('Payment recorded. The linked seller order and your expense are now marked paid.');
      await loadPurchases();
    } catch (error) {
      onError(error.message);
    } finally {
      setBusy(false);
    }
  };

  const cancelPurchase = async (purchase) => {
    const reason = window.prompt('Reason for cancelling this unpaid purchase:');
    if (!reason || reason.trim().length < 2) return;
    setBusy(true);
    try {
      await request('discover/purchases/' + purchase.id + '/cancel', {
        method: 'POST',
        body: { reason: reason.trim() },
      });
      onNotice('Purchase cancelled. Both businesses’ stock quantities were reconciled.');
      await loadPurchases();
    } catch (error) {
      onError(error.message);
    } finally {
      setBusy(false);
    }
  };

  const currency = selected?.default_currency || business?.default_currency || 'PKR';

  return (
    <section className="space-y-6 fade-in">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[10px] font-extrabold uppercase tracking-[.22em] text-saffron">Business network</p>
          <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-white sm:text-3xl">Discover businesses</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-neutral-400">
            Find suppliers, compare available stock, and connect directly with other business owners.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => { setSelected(null); setTab('discover'); }} className={tab === 'discover' ? 'btn' : 'btn-secondary'}>
            Discover
          </button>
          <button type="button" onClick={() => { setSelected(null); setTab('purchases'); }} className={tab === 'purchases' ? 'btn' : 'btn-secondary'}>
            My purchases
          </button>
        </div>
      </div>

      {tab === 'discover' && !selected && (
        <>
          <div className="panel p-4 sm:p-5">
            <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_220px]">
              <label className="block min-w-0">
                <span className="field-label">Search the network</span>
                <input className="field" value={query} onChange={(event) => setQuery(event.target.value)}
                  placeholder="Business name, owner, city or what they sell…" />
              </label>
              <label className="block min-w-0">
                <span className="field-label">Business type</span>
                <select className="field" value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}>
                  <option value="ALL">All businesses</option>
                  <option value="SAME">Same type as mine</option>
                  <option value="OTHER">Different types</option>
                </select>
              </label>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-500">
              <span>Showing businesses that have enabled public discovery.</span>
              <span>{businesses.length} businesses</span>
            </div>
          </div>

          {loading ? (
            <div className="panel p-12 text-center text-sm text-neutral-500">Loading business network…</div>
          ) : businesses.length === 0 ? (
            <div className="panel p-12 text-center">
              <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl border border-neutral-800 bg-neutral-950 text-xl text-saffron">⌕</div>
              <h2 className="mt-4 font-bold text-white">No businesses found</h2>
              <p className="mt-1 text-sm text-neutral-500">Try another search or broaden the business type filter.</p>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {businesses.map((item) => (
                <article key={item.id} className="panel group flex min-w-0 flex-col p-5 transition duration-200 hover:-translate-y-1 hover:border-saffron/40">
                  <div className="flex items-start justify-between gap-3">
                    <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-neutral-800 bg-neutral-950 text-lg font-black text-saffron">
                      {item.display_name?.[0]?.toUpperCase() || 'B'}
                    </div>
                    <span className="rounded-full border border-neutral-800 bg-neutral-950 px-2.5 py-1 text-[10px] font-bold text-neutral-400">
                      {label(item.business_type)}
                    </span>
                  </div>
                  <h2 className="mt-4 truncate text-lg font-extrabold text-white">{item.display_name}</h2>
                  <p className="mt-1 text-xs text-neutral-500">{item.public_city || 'Location not shared'} · {item.product_count || 0} listed products</p>
                  <p className="mt-3 min-h-[44px] line-clamp-2 text-sm leading-6 text-neutral-400">
                    {item.public_description || 'This business has not added a public description yet.'}
                  </p>
                  <div className="mt-4 flex items-center gap-2 border-t border-neutral-800 pt-4">
                    <div className="min-w-0 flex-1">
                      <p className="text-[10px] uppercase tracking-wider text-neutral-600">Business owner</p>
                      <p className="truncate text-xs font-semibold text-neutral-300">{item.owner_name || 'Owner account'}</p>
                    </div>
                    <button type="button" className="btn-secondary px-3 py-2 text-xs" disabled={busy || !item.owner_user_id}
                      onClick={() => startChat(item)}>Message</button>
                    <button type="button" className="btn px-3 py-2 text-xs" onClick={() => openBusiness(item)}>View stock</button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      )}

      {tab === 'discover' && selected && (
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="min-w-0 space-y-4">
            <button type="button" className="text-xs font-bold text-saffron hover:underline" onClick={() => { setSelected(null); setCart({}); }}>
              ← Back to businesses
            </button>
            <div className="panel p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-[10px] font-extrabold uppercase tracking-[.18em] text-saffron">{label(selected.business_type)}</p>
                  <h2 className="mt-2 text-2xl font-extrabold text-white">{selected.display_name}</h2>
                  <p className="mt-1 text-sm text-neutral-500">{selected.public_city || 'Location not shared'} · {selected.default_currency}</p>
                </div>
                <button type="button" className="btn-secondary" disabled={busy} onClick={() => startChat(selected)}>Message owner ↗</button>
              </div>
              {selected.public_description && <p className="mt-4 max-w-3xl text-sm leading-6 text-neutral-400">{selected.public_description}</p>}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-white">Available stock</h3>
                <p className="mt-1 text-xs text-neutral-500">Quantities are checked again by the server when you place an order.</p>
              </div>
              <input className="field max-w-xs" value={productQuery} onChange={(event) => setProductQuery(event.target.value)} placeholder="Search this catalog…" />
            </div>
            {busy && products.length === 0 ? (
              <div className="panel p-10 text-center text-sm text-neutral-500">Loading stock…</div>
            ) : products.length === 0 ? (
              <div className="panel p-10 text-center text-sm text-neutral-500">No active products are available in this catalog.</div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {products.map((product) => {
                  const available = Math.max(0, Number(product.current_stock) || 0);
                  const quantity = Number(cart[product.id] || 0);
                  const canBuy = product.track_inventory && available > 0;
                  return (
                    <article key={product.id} className="panel p-4 transition hover:border-neutral-700">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h4 className="truncate text-sm font-bold text-white">{product.name}</h4>
                          <p className="mt-1 text-[11px] text-neutral-600">{product.sku} · {product.unit_name || product.unit_code}</p>
                        </div>
                        <p className="shrink-0 text-sm font-extrabold text-saffron">{money(product.default_selling_price, currency)}</p>
                      </div>
                      <p className="mt-3 text-xs text-neutral-500">
                        {product.track_inventory ? (available + ' ' + product.unit_code + ' available') : 'Stock tracking disabled'}
                      </p>
                      <div className="mt-4 flex items-center justify-between gap-2">
                        <span className="text-xs text-neutral-500">{canBuy ? 'Select quantity' : 'Unavailable'}</span>
                        <div className="flex items-center gap-2">
                          <button type="button" className="btn-secondary h-8 w-8 p-0" disabled={!canBuy || quantity <= 0}
                            onClick={() => setQuantity(product, quantity - 1)}>−</button>
                          <span className="w-7 text-center text-sm font-bold tabular-nums text-white">{quantity}</span>
                          <button type="button" className="btn-secondary h-8 w-8 p-0" disabled={!canBuy || quantity >= available}
                            onClick={() => setQuantity(product, quantity + 1)}>+</button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          <aside className="panel sticky top-24 space-y-4 p-5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-[10px] font-extrabold uppercase tracking-[.18em] text-saffron">Purchase order</p>
                <h3 className="mt-1 text-lg font-extrabold text-white">Your stock request</h3>
              </div>
              <span className="rounded-full border border-neutral-800 bg-neutral-950 px-2.5 py-1 text-xs font-bold text-neutral-300">{count} units</span>
            </div>
            {cartLines.length === 0 ? (
              <p className="rounded-xl border border-dashed border-neutral-800 p-5 text-center text-xs leading-5 text-neutral-500">Choose products from this business to build your purchase.</p>
            ) : (
              <div className="max-h-56 space-y-3 overflow-y-auto">
                {cartLines.map((item) => (
                  <div key={item.id} className="flex items-start justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-neutral-200">{item.name}</p>
                      <p className="mt-1 text-neutral-500">{item.quantity} × {money(item.default_selling_price, currency)}</p>
                    </div>
                    <span className="shrink-0 font-bold text-white">{money(item.lineTotal, currency)}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="flex items-center justify-between border-t border-neutral-800 pt-3">
              <span className="text-sm font-semibold text-neutral-400">Estimated total</span>
              <strong className="text-xl font-extrabold text-saffron">{money(total, currency)}</strong>
            </div>
            <label className="block">
              <span className="field-label">Payment method</span>
              <select className="field" value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)}>
                {PAYMENT_METHODS.map((method) => <option key={method} value={method}>{label(method)}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="field-label">Payment status</span>
              <select className="field" value={paymentStatus} onChange={(event) => setPaymentStatus(event.target.value)}>
                <option value="UNPAID">Unpaid — settle later</option>
                <option value="PAID">Paid now</option>
              </select>
            </label>
            <button type="button" className="btn w-full" disabled={busy || cartLines.length === 0} onClick={buyStock}>
              {busy ? 'Processing purchase…' : 'Confirm purchase'}
            </button>
            <p className="text-[10px] leading-5 text-neutral-600">
              Confirming creates a SUPPLIES expense in your Finance records and adds the received quantity to your inventory. Stock is reserved from the seller in the same database transaction.
            </p>
          </aside>
        </div>
      )}

      {tab === 'purchases' && (
        <section className="panel overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-800 p-5">
            <div>
              <h2 className="font-extrabold text-white">Business purchases</h2>
              <p className="mt-1 text-xs text-neutral-500">Purchases also appear in Finance → Expenses under Supplies.</p>
            </div>
            <button type="button" className="btn-secondary px-3 py-2 text-xs" onClick={() => loadPurchases().catch((error) => onError(error.message))}>Refresh</button>
          </div>
          {purchases.length === 0 ? (
            <div className="p-12 text-center text-sm text-neutral-500">No business-to-business purchases recorded yet.</div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Reference</th><th>Supplier</th><th>Amount</th><th>Payment</th><th>Status</th><th>Date</th><th /></tr></thead>
                <tbody>
                  {purchases.map((item) => (
                    <tr key={item.id}>
                      <td className="font-semibold text-white">{item.reference_no}</td>
                      <td>{item.seller_name}</td>
                      <td className="font-bold text-saffron">{money(item.amount, item.default_currency || currency)}</td>
                      <td><Status value={item.payment_status} /></td>
                      <td><Status value={item.transaction_status} /></td>
                      <td>{item.created_at ? new Date(item.created_at).toLocaleDateString() : '—'}</td>
                      <td>
                        {item.payment_status === 'UNPAID' && item.transaction_status === 'RECORDED' && (
                          <div className="flex items-center gap-3">
                            <button type="button" disabled={busy} className="text-xs font-semibold text-emerald-300 hover:underline" onClick={() => markPurchasePaid(item)}>
                              Mark paid
                            </button>
                            <button type="button" disabled={busy} className="text-xs font-semibold text-red-300 hover:underline" onClick={() => cancelPurchase(item)}>
                              Cancel
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </section>
  );
}
