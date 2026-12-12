import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from './api';
import CustomerSupportPanel from './CustomerSupportPanel';

// Generate an idempotency key across browsers that do not implement createIdempotencyKey().
const createIdempotencyKey = () => {
  const cryptoApi = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (typeof cryptoApi?.randomUUID === 'function') return cryptoApi.randomUUID();

  if (typeof cryptoApi?.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    cryptoApi.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  }

  // Last-resort compatibility fallback for older/non-secure browser contexts.
  return 'order-' + Date.now().toString(36) + '-' +
    Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
};

const money = (value, currency = 'PKR') => {
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 2 }).format(Number(value || 0)); }
  catch { return currency + ' ' + String(value ?? 0); }
};
const date = (value) => value ? new Date(value).toLocaleString() : '—';
const label = (value) => String(value || '—').replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
const Status = ({ value }) => <span className="inline-flex rounded-full border border-neutral-700 bg-neutral-900 px-2.5 py-1 text-xs font-semibold text-neutral-300">{label(value)}</span>;

export default function CustomerDashboard({ token, signOut }) {
  const [tab, setTab] = useState('discover');
  const [dashboard, setDashboard] = useState({ store_count: 0, product_count: 0, new_store_count: 0, recently_registered: [] });
  const [stores, setStores] = useState([]);
  const [query, setQuery] = useState('');
  const [storeType, setStoreType] = useState('ALL');
  const [store, setStore] = useState(null);
  const [supportEnabled, setSupportEnabled] = useState(false);
  const [products, setProducts] = useState([]);
  const [imageUrls, setImageUrls] = useState({});
  const [cart, setCart] = useState({});
  const [paymentAccountId, setPaymentAccountId] = useState('');
  const [proofKey, setProofKey] = useState('');
  const [proofName, setProofName] = useState('');
  const [orders, setOrders] = useState([]);
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [reviewTarget, setReviewTarget] = useState(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewText, setReviewText] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadDashboard = useCallback(async () => {
    const [dash, directory, myOrders] = await Promise.all([
      api('marketplace/dashboard', { token }),
      api('marketplace/businesses', { token, query: { limit: 24 } }),
      api('marketplace/orders', { token, query: { limit: 30 } }),
    ]);
    setDashboard(dash.data || {});
    setStores(directory.data || []);
    setOrders(myOrders.data || []);
  }, [token]);

  useEffect(() => {
    loadDashboard().catch((e) => {
      if (e.status === 401) signOut('login');
      else setError(e.message);
    }).finally(() => setLoading(false));
  }, [loadDashboard, signOut]);

  const openStore = async (item) => {
    setBusy(true); setError(''); setNotice('');
    try {
      const [profile, catalog, support] = await Promise.all([
        api('marketplace/businesses/' + encodeURIComponent(item.slug), { token }),
        api('marketplace/businesses/' + encodeURIComponent(item.slug) + '/products', { token, query: { limit: 100 } }),
        api('marketplace/businesses/' + encodeURIComponent(item.slug) + '/support', { token }).catch(() => ({ data: { enabled: false } })),
      ]);
      setStore(profile.data);
      setSupportEnabled(Boolean(support.data?.enabled));
      setProducts(catalog.data || []);
      setCart({});
      setPaymentAccountId(profile.data?.payment_accounts?.[0]?.id || '');
      setProofKey(''); setProofName(''); setImageUrls({});
      setSelectedOrder(null); setTab('store');
      const ids = (catalog.data || []).filter((p) => p.image_s3_key).map((p) => p.id);
      if (ids.length) {
        api('marketplace/businesses/' + encodeURIComponent(item.slug) + '/product-images', {
          method: 'POST', token, body: { product_ids: ids },
        }).then((r) => setImageUrls(r.data?.urls || {})).catch(() => {});
      }
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };

  const searchStores = async (e) => {
    e?.preventDefault();
    setBusy(true); setError('');
    try {
      const result = await api('marketplace/businesses', { token, query: { q: query, limit: 50 } });
      setStores(result.data || []); setStoreType('ALL'); setTab('discover');
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };

  const setQuantity = (id, value) => {
    const n = Math.max(0, Math.min(9999, Number(value) || 0));
    setCart((old) => {
      const next = { ...old };
      if (n <= 0) delete next[id]; else next[id] = n;
      return next;
    });
  };

  const cartLines = useMemo(() => products.filter((p) => cart[p.id] > 0).map((p) => ({
    ...p, quantity: cart[p.id], lineTotal: Number(p.default_selling_price) * cart[p.id],
  })), [products, cart]);
  const total = cartLines.reduce((sum, p) => sum + p.lineTotal, 0);
  const storeTypes = useMemo(() => [...new Set(stores.map((item) => item.business_type).filter(Boolean))].sort(), [stores]);
  const visibleStores = useMemo(
    () => storeType === 'ALL' ? stores : stores.filter((item) => item.business_type === storeType),
    [stores, storeType],
  );

  const uploadProof = async (file) => {
    if (!store || !file) return;
    setError(''); setProofKey(''); setProofName('');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Payment proof must be a JPEG, PNG, or WebP image.'); return;
    }
    if (file.size < 1 || file.size > 5 * 1024 * 1024) {
      setError('Payment screenshot must be between 1 byte and 5 MB.'); return;
    }
    setBusy(true);
    try {
      const path = 'marketplace/businesses/' + encodeURIComponent(store.slug) + '/payment-proof-upload';
      const presign = await api(path, {
        method: 'POST', token,
        body: { content_type: file.type, file_size: file.size },
      });
      const target = presign.data;
      let key = target.object_key;
      let uploaded = false;
      try {
        const put = await fetch(target.upload_url, {
          method: 'PUT', headers: { 'Content-Type': file.type }, body: file,
        });
        uploaded = put.ok;
      } catch { /* Use authenticated API upload below. */ }
      if (!uploaded) {
        const response = await fetch('/api/marketplace/businesses/' + encodeURIComponent(store.slug) + '/payment-proof-upload/raw', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + token, 'Content-Type': file.type },
          body: file,
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || 'Payment screenshot upload failed (' + response.status + ')');
        key = result.data?.object_key;
      }
      if (!key) throw new Error('Screenshot uploaded, but storage did not return a file key.');
      setProofKey(key); setProofName(file.name);
      setNotice('Payment screenshot uploaded. You can now submit your order.');
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };

  const refreshOrders = async () => {
    const result = await api('marketplace/orders', { token, query: { limit: 50 } });
    setOrders(result.data || []);
  };

  const placeOrder = async (e) => {
    e.preventDefault();
    if (!store) return;
    if (!cartLines.length) return setError('Add at least one product to your cart.');
    if (!paymentAccountId) return setError('Choose a store bank or wallet account.');
    if (!proofKey) return setError('Upload the payment screenshot before placing the order.');
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await api('marketplace/businesses/' + encodeURIComponent(store.slug) + '/orders', {
        method: 'POST', token,
        headers: { 'Idempotency-Key': createIdempotencyKey() },
        body: {
          items: cartLines.map((p) => ({ product_id: p.id, quantity: String(p.quantity) })),
          payment_account_id: paymentAccountId,
          payment_proof_s3_key: proofKey,
        },
      });
      setCart({}); setProofKey(''); setProofName('');
      setSelectedOrder(result.data);
      setNotice('Order ' + result.data.reference_no + ' submitted. The store will verify your payment.');
      await refreshOrders();
      setTab('orders');
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };

  const openOrder = async (order) => {
    setBusy(true); setError('');
    try {
      const result = await api('marketplace/orders/' + order.id, { token });
      setSelectedOrder(result.data); setReviewTarget(null);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };

  const submitReview = async (e) => {
    e.preventDefault();
    if (!reviewTarget || !selectedOrder) return;
    setBusy(true); setError('');
    try {
      await api('marketplace/orders/' + selectedOrder.id + '/reviews', {
        method: 'POST', token,
        body: {
          business_id: selectedOrder.business_id,
          product_id: reviewTarget.product_id,
          rating: reviewRating,
          review_text: reviewText.trim(),
        },
      });
      setNotice('Thanks — your verified-purchase review has been published.');
      setReviewTarget(null); setReviewText('');
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };

  if (loading) return (
    <div className="customer-page min-h-screen text-white">
      <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:px-8">
        <div className="mb-8 flex items-center justi      <header className="sticky top-0 z-40 border-b border-neutral-800/90 bg-[#080808]/95 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-4 py-3.5 sm:px-6 lg:px-8">
          <button
            type="button"
            className="group flex shrink-0 items-center gap-3 text-left"
            onClick={() => { setStore(null); setTab('discover'); }}
            aria-label="Karobar marketplace home"
          >
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-saffron text-lg font-black text-black transition-transform duration-200 group-hover:rotate-[-5deg]">K</span>
            <span className="leading-tight">
              <span className="block text-lg font-extrabold tracking-tight">Karobar<span className="text-saffron">.</span></span>
              <span className="block text-[9px] font-bold uppercase tracking-[.22em] text-neutral-500">Marketplace</span>
            </span>
          </button>

          <nav className="flex min-w-0 items-center gap-1 sm:gap-2" aria-label="Customer navigation">
            <button
              type="button"
              aria-current={tab === 'discover' || tab === 'store' ? 'page' : undefined}
              className={tab === 'discover' || tab === 'store' ? 'customer-nav-pill customer-nav-pill-active' : 'customer-nav-pill'}
              onClick={() => { setStore(null); setTab('discover'); }}
            >
              <span className="hidden sm:inline">Discover</span><span className="sm:hidden">Explore</span>
            </button>
            <button
              type="button"
              aria-current={tab === 'orders' ? 'page' : undefined}
              className={tab === 'orders' ? 'customer-nav-pill customer-nav-pill-active' : 'customer-nav-pill'}
              onClick={() => { setStore(null); setSelectedOrder(null); setTab('orders'); }}
            >
              My orders
            </button>
            {supportEnabled && store && (
              <button
                type="button"
                aria-current={tab === 'support' ? 'page' : undefined}
                className={tab === 'support' ? 'customer-nav-pill customer-nav-pill-active' : 'customer-nav-pill'}
                onClick={() => setTab('support')}
              >
                Support
              </button>
            )}
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            {tab === 'store' && cartLines.length > 0 && (
              <span className="hidden rounded-full border border-saffron/30 bg-[#251a0b] px-3 py-2 text-xs font-bold text-saffron md:inline-flex">
                {cartLines.reduce((sum, item) => sum + item.quantity, 0)} in cart
              </span>
            )}
            <button type="button" className="customer-signout" onClick={() => signOut('login')}>Sign out</button>
          </div>
        </div>
      </header>251a0b] px-3 py-2 text-sm text-saffron' : 'rounded-lg px-3 py-2 text-sm text-neutral-400 hover:bg-neutral-900'} onClick={() => { setStore(null); setSelectedOrder(null); setTab('orders'); }}>My orders</button>
            {supportEnabled && store && <button className={tab === 'support' ? 'rounded-lg bg-[#251a0b] px-3 py-2 text-sm text-saffron' : 'rounded-lg px-3 py-2 text-sm text-neutral-400 hover:bg-neutral-900'} onClick={() => setTab('support')}>Store support</button>}
            <button className="btn-secondary px-3 py-2 text-sm" onClick={() => signOut('login')}>Sign out</button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1440px] space-y-7 px-4 py-7 sm:px-6 lg:px-8">
        {error && <div role="alert" className="rounded-xl border border-red-900 bg-red-950/40 p-3 text-sm text-red-300">{error}<button className="float-right" onClick={() => setError('')}>×</button></div>}
        {notice && <div className="rounded-xl border border-emerald-900 bg-emerald-950/30 p-3 text-sm text-emerald-300">{notice}<button className="float-right" onClick={() => setNotice('')}>×</button></div>}

        {(tab === 'discover' || tab === 'store') && (
          <>
            {tab === 'discover' ? (
              <div className="customer-rise space-y-8">
                <section className="relative overflow-hidden rounded-3xl border border-neutral-800 bg-[#101010] p-6 sm:p-8 lg:p-10">
                  <div className="absolute bottom-0 left-0 top-0 w-1 bg-saffron" />
                  <div className="grid gap-8 lg:grid-cols-[1.25fr_.75fr] lg:items-end">
                    <div className="pl-2">
                      <p className="flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-[.24em] text-saffron">
                        <span className="h-1.5 w-1.5 rounded-full bg-saffron" />
                        Your local marketplace
                      </p>
                      <h1 className="mt-4 max-w-2xl text-3xl font-extrabold leading-[1.08] tracking-tight sm:text-5xl">
                        Good finds are <span className="text-saffron">closer</span> than you think.
                      </h1>
                      <p className="mt-4 max-w-xl text-sm leading-6 text-neutral-400 sm:text-base">
                        Explore independent businesses, browse their catalogues, and keep every purchase in one place.
                      </p>
                    </div>
                    <div className="grid grid-cols-3 gap-2 sm:gap-3">
                      <div className="customer-stat rounded-2xl border border-neutral-800 bg-[#0a0a0a] p-3 sm:p-4">
                        <span className="block text-2xl font-extrabold tabular-nums sm:text-3xl">{dashboard.store_count || 0}</span>
                        <span className="mt-1 block text-[10px] font-semibold uppercase tracking-wider text-neutral-500 sm:text-xs">Stores</span>
                      </div>
                      <div className="customer-stat rounded-2xl border border-neutral-800 bg-[#0a0a0a] p-3 sm:p-4">
                        <span className="block text-2xl font-extrabold tabular-nums sm:text-3xl">{dashboard.product_count || 0}</span>
                        <span className="mt-1 block text-[10px] font-semibold uppercase tracking-wider text-neutral-500 sm:text-xs">Products</span>
                      </div>
                      <div className="customer-stat rounded-2xl border border-neutral-800 bg-[#0a0a0a] p-3 sm:p-4">
                        <span className="block text-2xl font-extrabold tabular-nums sm:text-3xl">{dashboard.new_store_count || 0}</span>
                        <span className="mt-1 block text-[10px] font-semibold uppercase tracking-wider text-neutral-500 sm:text-xs">New stores</span>
                      </div>
                    </div>
                  </div>
                </section>

                <section className="space-y-5">
                  <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-[.2em] text-saffron">Find your next favourite</p>
                      <h2 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl">Explore businesses</h2>
                      <p className="mt-1 text-sm text-neutral-500">Search by store name, city, or what you need.</p>
                    </div>
                    <span className="text-xs text-neutral-500">{visibleStores.length} {visibleStores.length === 1 ? 'store' : 'stores'} shown</span>
                  </div>

                  <form onSubmit={searchStores} className="customer-search-wrap flex flex-col gap-2 rounded-2xl border border-neutral-800 bg-[#101010] p-2 sm:flex-row">
                    <label className="flex min-w-0 flex-1 items-center gap-3 px-3">
                      <span aria-hidden="true" className="text-xl text-neutral-500">⌕</span>
                      <input
                        className="min-w-0 flex-1 bg-transparent py-2.5 text-sm text-white outline-none placeholder:text-neutral-600"
                        placeholder="Search stores, cities and descriptions…"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        aria-label="Search public stores"
                      />
                      {query && <button type="button" className="px-1 text-sm text-neutral-500 hover:text-white" onClick={() => setQuery('')} aria-label="Clear search">×</button>}
                    </label>
                    <button type="submit" className="btn min-w-28" disabled={busy}>{busy ? 'Searching…' : 'Search stores'}</button>
                  </form>

                  {storeTypes.length > 0 && (
                    <div className="flex flex-wrap gap-2" aria-label="Filter by business type">
                      <button type="button" className={storeType === 'ALL' ? 'customer-filter customer-filter-active' : 'customer-filter'} onClick={() => setStoreType('ALL')}>All stores</button>
                      {storeTypes.map((type) => (
                        <button key={type} type="button" className={storeType === type ? 'customer-filter customer-filter-active' : 'customer-filter'} onClick={() => setStoreType(type)}>{label(type)}</button>
                      ))}
                    </div>
                  )}

                  {visibleStores.length ? (
                    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                      {visibleStores.map((item) => (
                        <article key={item.id} className="customer-store-card flex min-w-0 flex-col rounded-2xl border border-neutral-800 bg-[#101010] p-5">
                          <div className="flex items-start gap-3">
                            <div className="grid h-12 w-12 shrink-0 place-items-center rounded-xl border border-saffron/20 bg-[#251a0b] text-lg font-black text-saffron">
                              {item.display_name?.[0]?.toUpperCase() || 'K'}
                            </div>
                            <div className="min-w-0 flex-1">
                              <h3 className="truncate text-base font-bold text-white">{item.display_name}</h3>
                              <p className="mt-1 text-[10px] font-bold uppercase tracking-[.14em] text-saffron">{label(item.business_type)}</p>
                            </div>
                            <span className="shrink-0 rounded-lg border border-neutral-800 bg-[#090909] px-2 py-1 text-[10px] font-semibold text-neutral-400">
                              {item.product_count || 0} listings
                            </span>
                          </div>
                          <p className="mt-4 min-h-[3.5rem] text-sm leading-6 text-neutral-400">
                            {item.public_description || 'Open this storefront to explore its available products and details.'}
                          </p>
                          <div className="mt-4 flex items-center justify-between gap-3 border-t border-neutral-800 pt-3 text-xs text-neutral-500">
                            <span className="truncate">{item.public_city || 'Pakistan'}</span>
                            <span className="shrink-0">Joined {date(item.created_at)}</span>
                          </div>
                          <button type="button" className="customer-open-store mt-4 flex w-full items-center justify-between rounded-xl border border-neutral-700 bg-[#171717] px-4 py-3 text-sm font-bold text-white" onClick={() => openStore(item)} disabled={busy}>
                            <span>{busy ? 'Opening…' : 'Visit storefront'}</span>
                            <span aria-hidden="true" className="text-saffron transition-transform duration-200 group-hover:translate-x-1">→</span>
                          </button>
                        </article>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-dashed border-neutral-800 bg-[#101010] px-6 py-12 text-center">
                      <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl border border-neutral-800 bg-[#080808] text-xl text-neutral-500">⌕</span>
                      <p className="mt-4 font-bold text-white">No stores in this view</p>
                      <p className="mt-1 text-sm text-neutral-500">Try a different search or select another business type.</p>
                      <button type="button" className="mt-4 text-xs font-bold text-saffron hover:underline" onClick={() => { setStoreType('ALL'); setQuery(''); }}>Clear filters</button>
                    </div>
                  )}
                </section>

                {(dashboard.recently_registered || []).length > 0 && (
                  <section className="rounded-2xl border border-neutral-800 bg-[#101010] p-5 sm:p-6">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-[.2em] text-saffron">Fresh on Karobar</p>
                        <h2 className="mt-1 text-lg font-extrabold">Recently joined</h2>
                      </div>
                      <span className="text-xs text-neutral-500">{dashboard.recently_registered.length} new</span>
                    </div>
                    <div className="mt-4 divide-y divide-neutral-800">
                      {dashboard.recently_registered.slice(0, 4).map((item) => (
                        <button key={item.id} type="button" onClick={() => openStore(item)} disabled={busy} className="customer-recent-row flex w-full items-center gap-3 py-3 text-left">
                          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-neutral-800 bg-[#080808] text-sm font-bold text-saffron">{item.display_name?.[0]?.toUpperCase() || 'K'}</span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold text-white">{item.display_name}</span>
                            <span className="mt-0.5 block truncate text-xs text-neutral-500">{item.public_city || 'Pakistan'} · {label(item.business_type)}</span>
                          </span>
                          <span className="shrink-0 text-xs text-neutral-500">{date(item.created_at)}</span>
                          <span className="text-saffron">→</span>
                        </button>
                      ))}
                    </div>
                  </section>
                )}
              </div>
            ) : (
              <div className="customer-rise grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_370px]">
                <section className="min-w-0 space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <button type="button" className="inline-flex items-center gap-2 text-sm font-semibold text-neutral-400 transition hover:text-saffron" onClick={() => { setStore(null); setTab('discover'); }}>
                      <span aria-hidden="true">←</span> Back to discovery
                    </button>
                    <span className="rounded-full border border-emerald-900/70 bg-emerald-950/30 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[.15em] text-emerald-300">Public storefront</span>
                  </div>

                  <section className="overflow-hidden rounded-3xl border border-neutral-800 bg-[#101010]">
                    <div className="h-1 w-full bg-saffron" />
                    <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-start sm:p-7">
                      <div className="grid h-20 w-20 shrink-0 place-items-center rounded-2xl border border-saffron/25 bg-[#251a0b] text-3xl font-black text-saffron sm:h-24 sm:w-24">
                        {store?.display_name?.[0]?.toUpperCase() || 'K'}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-[10px] font-bold uppercase tracking-[.2em] text-saffron">{label(store?.business_type)} · Store profile</p>
                        <h1 className="mt-2 text-2xl font-extrabold tracking-tight sm:text-3xl">{store?.display_name}</h1>
                        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-neutral-400">
                          <span className="rounded-lg border border-neutral-800 bg-[#080808] px-2.5 py-1.5">{store?.public_profile?.public_city || 'Pakistan'}</span>
                          <span className="rounded-lg border border-neutral-800 bg-[#080808] px-2.5 py-1.5">{products.length} products</span>
                          {supportEnabled && <span className="rounded-lg border border-emerald-900/60 bg-emerald-950/20 px-2.5 py-1.5 text-emerald-300">Support available</span>}
                        </div>
                        {store?.public_profile?.public_description && <p className="mt-4 max-w-3xl text-sm leading-6 text-neutral-400">{store.public_profile.public_description}</p>}
                        <div className="mt-4 flex flex-wrap items-center gap-3">
                          {store?.public_profile?.public_website && <a className="text-xs font-bold text-saffron transition hover:text-white" href={store.public_profile.public_website} target="_blank" rel="noreferrer">Visit website ↗</a>}
                          {supportEnabled && <button type="button" className="rounded-lg border border-neutral-700 bg-[#171717] px-3 py-2 text-xs font-bold text-white transition hover:border-saffron/50 hover:text-saffron" onClick={() => setTab('support')}>Ask the store ↗</button>}
                        </div>
                      </div>
                    </div>
                  </section>

                  <section className="space-y-4">
                    <div className="flex flex-wrap items-end justify-between gap-3">
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-[.2em] text-saffron">Browse catalogue</p>
                        <h2 className="mt-1 text-xl font-extrabold sm:text-2xl">Available products</h2>
                      </div>
                      <span className="text-xs text-neutral-500">{products.length} listed</span>
                    </div>

                    {products.length ? (
                      <div className="grid gap-4 sm:grid-cols-2">
                        {products.map((product) => (
                          <article key={product.id} className="customer-product-card overflow-hidden rounded-2xl border border-neutral-800 bg-[#101010]">
                            <div className="customer-product-image-wrap relative flex h-48 items-center justify-center overflow-hidden bg-[#090909]">
                              {imageUrls[product.id] ? (
                                <img src={imageUrls[product.id]} alt={product.name} className="customer-product-image h-full w-full object-contain p-4" loading="lazy" />
                              ) : (
                                <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-neutral-700">
                                  <span className="text-4xl">◇</span>
                                  <span className="text-[9px] font-bold uppercase tracking-[.2em]">Product image</span>
                                </div>
                              )}
                              <span className="absolute left-3 top-3 rounded-lg border border-neutral-700/80 bg-black/75 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-neutral-300">{product.category_name || 'Product'}</span>
                              {cart[product.id] > 0 && <span className="absolute right-3 top-3 rounded-lg bg-saffron px-2 py-1 text-[10px] font-extrabold text-black">{cart[product.id]} in cart</span>}
                            </div>
                            <div className="p-4">
                              <h3 className="truncate text-base font-bold text-white">{product.name}</h3>
                              <p className="mt-1 min-h-10 text-xs leading-5 text-neutral-500">{product.description || product.sku || 'Available from this store.'}</p>
                              <div className="mt-3 flex items-end justify-between gap-3 border-t border-neutral-800 pt-3">
                                <div className="min-w-0">
                                  <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500">Price</p>
                                  <p className="mt-0.5 truncate text-lg font-extrabold text-saffron">{money(product.default_selling_price, store.default_currency)}</p>
                                </div>
                                <p className="shrink-0 text-right text-[10px] font-medium text-neutral-500">
                                  {product.track_inventory ? product.current_stock + ' ' + product.unit_code + ' available' : product.unit_code}
                                </p>
                              </div>
                              <div className="mt-4 flex items-center gap-2">
                                <div className="customer-stepper flex h-10 items-center rounded-xl border border-neutral-800 bg-[#080808]">
                                  <button type="button" className="grid h-9 w-9 place-items-center text-base text-neutral-400 transition hover:text-saffron disabled:opacity-30" onClick={() => setQuantity(product.id, Math.max(0, (cart[product.id] || 0) - 1))} disabled={!cart[product.id]} aria-label={'Decrease ' + product.name + ' quantity'}>−</button>
                                  <input aria-label={'Quantity for ' + product.name} type="number" min="0" max="9999" step={product.decimal_places > 0 ? 'any' : '1'} className="w-12 bg-transparent text-center text-sm font-bold text-white outline-none" value={cart[product.id] || ''} onChange={(e) => setQuantity(product.id, e.target.value)} placeholder="0" />
                                  <button type="button" className="grid h-9 w-9 place-items-center text-base text-neutral-400 transition hover:text-saffron" onClick={() => setQuantity(product.id, (cart[product.id] || 0) + 1)} aria-label={'Increase ' + product.name + ' quantity'}>+</button>
                                </div>
                                <button type="button" className="btn flex-1" onClick={() => setQuantity(product.id, Math.max(1, cart[product.id] || 1))}>Add to cart</button>
                              </div>
                            </div>
                          </article>
                        ))}
                      </div>
                    ) : (
                      <div className="rounded-2xl border border-dashed border-neutral-800 bg-[#101010] px-6 py-12 text-center">
                        <span className="text-3xl text-neutral-600">◇</span>
                        <p className="mt-3 font-bold">Nothing listed just yet</p>
                        <p className="mt-1 text-sm text-neutral-500">This storefront has not published any active products.</p>
                      </div>
                    )}
                  </section>
                </section>

                <aside className="customer-cart-panel rounded-2xl border border-neutral-800 bg-[#101010] p-5 xl:sticky xl:top-24">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-[.2em] text-saffron">Checkout</p>
                      <h2 className="mt-1 text-xl font-extrabold">Your cart</h2>
                    </div>
                    <span className="rounded-full border border-neutral-800 bg-[#080808] px-3 py-1 text-xs font-bold text-neutral-300">{cartLines.reduce((sum, item) => sum + item.quantity, 0)} qty</span>
                  </div>

                  {cartLines.length ? (
                    <div className="mt-5 space-y-3">
                      {cartLines.map((item) => (
                        <div key={item.id} className="flex items-start gap-3 border-b border-neutral-800 pb-3">
                          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-neutral-800 bg-[#080808] text-sm font-bold text-saffron">{item.name?.[0]?.toUpperCase() || 'P'}</div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-white">{item.name}</p>
                            <p className="mt-0.5 text-xs text-neutral-500">{item.quantity} × {money(item.default_selling_price, store.default_currency)}</p>
                          </div>
                          <div className="text-right">
                            <p className="text-sm font-bold text-white">{money(item.lineTotal, store.default_currency)}</p>
                            <button type="button" className="mt-1 text-[10px] font-semibold text-red-400 transition hover:text-red-300" onClick={() => setQuantity(item.id, 0)}>Remove</button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="mt-5 rounded-xl border border-dashed border-neutral-800 bg-[#080808] px-4 py-6 text-center">
                      <span className="text-2xl text-neutral-600">＋</span>
                      <p className="mt-2 text-sm font-semibold text-neutral-300">Your cart is empty</p>
                      <p className="mt-1 text-xs leading-5 text-neutral-500">Add a product to begin checkout.</p>
                    </div>
                  )}

                  <div className="mt-4 flex items-center justify-between border-t border-neutral-800 pt-4">
                    <span className="text-sm font-semibold text-neutral-400">Order total</span>
                    <strong className="text-xl font-extrabold text-saffron">{money(total, store.default_currency)}</strong>
                  </div>

                  <form onSubmit={placeOrder} className="mt-5 space-y-4">
                    <div className="flex items-center gap-2">
                      <span className="grid h-6 w-6 place-items-center rounded-full bg-saffron text-[10px] font-black text-black">1</span>
                      <span className="text-sm font-bold">Payment details</span>
                    </div>
                    <p className="text-xs leading-5 text-neutral-500">Send payment to the store’s account below, then attach the transaction screenshot. Your order remains pending until the store verifies it.</p>
                    <label className="block">
                      <span className="field-label">Receiving account *</span>
                      <select className="field" required value={paymentAccountId} onChange={(e) => setPaymentAccountId(e.target.value)}>
                        <option value="">Choose bank or wallet…</option>
                        {(store?.payment_accounts || []).map((account) => <option key={account.id} value={account.id}>{account.label} · {label(account.provider)}</option>)}
                      </select>
                    </label>
                    {(store?.payment_accounts || []).filter((account) => account.id === paymentAccountId).map((account) => (
                      <div key={account.id} className="rounded-xl border border-neutral-800 bg-[#080808] p-3">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">Account title</p>
                        <p className="mt-1 text-sm font-semibold text-white">{account.account_title}</p>
                        <p className="mt-2 break-all font-mono text-sm font-bold text-saffron">{account.account_number}</p>
                        {account.instructions && <p className="mt-2 text-xs leading-5 text-neutral-500">{account.instructions}</p>}
                      </div>
                    ))}
                    {!store?.payment_accounts?.length && <p className="rounded-xl border border-amber-900/70 bg-amber-950/25 p-3 text-xs leading-5 text-amber-200">This store has not configured a receiving account yet, so online checkout is unavailable.</p>}

                    <div className="border-t border-neutral-800 pt-4">
                      <div className="mb-3 flex items-center gap-2">
                        <span className="grid h-6 w-6 place-items-center rounded-full bg-neutral-800 text-[10px] font-black text-white">2</span>
                        <span className="text-sm font-bold">Upload payment proof</span>
                      </div>
                      <label className="customer-upload-field flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-neutral-700 bg-[#080808] px-4 py-5 text-center transition hover:border-saffron/60" >
                        <span className="text-xl text-saffron">↑</span>
                        <span className="mt-2 text-xs font-bold text-white">{proofName ? 'Replace screenshot' : 'Choose screenshot'}</span>
                        <span className="mt-1 text-[10px] text-neutral-500">PNG, JPEG or WebP · up to 5 MB</span>
                        <input className="sr-only" type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={(e) => { const file = e.target.files?.[0]; if (file) uploadProof(file); e.target.value = ''; }} />
                      </label>
                      {proofName && <p className="mt-2 truncate text-xs font-medium text-emerald-300">Uploaded: {proofName}</p>}
                    </div>

                    <button className="btn w-full !py-3" disabled={busy || !cartLines.length || !paymentAccountId || !proofKey || !store?.payment_accounts?.length}>
                      {busy ? 'Submitting…' : 'Place order'}
                    </button>
                    <p className="text-center text-[10px] leading-5 text-neutral-600">Your payment details are shared only with this store to process the order.</p>
                  </form>
                </aside>
              </div>
            )}
          </>
        )}

        {tab === 'support' && store && supportEnabled && <CustomerSupportPanel store={store} token={token} orders={orders} onBack={() => setTab('store')} />}

        {tab === 'orders' && (
          <section className="space-y-5">
            <div><p className="text-xs font-bold uppercase tracking-widest text-saffron">Your account</p><h1 className="mt-1 text-3xl font-extrabold">My orders</h1><p className="mt-2 text-sm text-neutral-500">See payment verification, fulfillment and delivery tracking for your purchases.</p></div>
            {selectedOrder ? (
              <div className="panel space-y-5 p-5 sm:p-7">
                <div className="flex flex-wrap items-start justify-between gap-3"><div><button className="text-xs text-saffron hover:underline" onClick={() => setSelectedOrder(null)}>← Back to orders</button><h2 className="mt-2 text-xl font-bold">{selectedOrder.business_name}</h2><p className="mt-1 text-xs text-neutral-500">{selectedOrder.reference_no} · {date(selectedOrder.created_at)}</p></div><strong className="text-xl text-saffron">{money(selectedOrder.amount, selectedOrder.default_currency)}</strong></div>
                <div className="grid gap-3 sm:grid-cols-3"><div className="rounded-xl bg-neutral-950 p-3"><p className="text-xs text-neutral-500">Order status</p><div className="mt-2"><Status value={selectedOrder.transaction_status} /></div></div><div className="rounded-xl bg-neutral-950 p-3"><p className="text-xs text-neutral-500">Payment verification</p><div className="mt-2"><Status value={selectedOrder.payment_approval_status} /></div></div><div className="rounded-xl bg-neutral-950 p-3"><p className="text-xs text-neutral-500">Fulfillment</p><div className="mt-2"><Status value={selectedOrder.fulfillment_status || 'NOT_STARTED'} /></div></div></div>
                {selectedOrder.payment_approval_note && <p className="rounded-xl border border-neutral-800 bg-neutral-950 p-3 text-sm text-neutral-300">Store payment note: {selectedOrder.payment_approval_note}</p>}
                {selectedOrder.fulfillment_tracking_no && <p className="rounded-xl border border-neutral-800 bg-neutral-950 p-3 text-sm">Tracking reference: <strong className="text-saffron">{selectedOrder.fulfillment_tracking_no}</strong></p>}
                {selectedOrder.fulfillment_note && <p className="text-sm text-neutral-400">{selectedOrder.fulfillment_note}</p>}
                <div><h3 className="font-bold">Items</h3><div className="mt-3 divide-y divide-neutral-800">{(selectedOrder.items || []).map((item) => <div key={item.product_id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"><div><p className="font-medium">{item.product_name}</p><p className="text-xs text-neutral-500">{item.quantity} × {money(item.selling_price, selectedOrder.default_currency)}</p></div><div className="text-right"><p>{money(item.line_total, selectedOrder.default_currency)}</p>{selectedOrder.transaction_status === 'COMPLETED' && selectedOrder.payment_status === 'PAID' && <button className="mt-1 text-xs text-saffron underline" onClick={() => { setReviewTarget(item); setReviewRating(5); setReviewText(''); }}>Write a review</button>}</div></div>)}</div></div>
                {reviewTarget && <form onSubmit={submitReview} className="rounded-xl border border-neutral-800 bg-neutral-950 p-4"><h3 className="font-bold">Review {reviewTarget.product_name}</h3><label className="mt-3 block"><span className="field-label">Rating</span><select className="field" value={reviewRating} onChange={(e) => setReviewRating(Number(e.target.value))}>{[5,4,3,2,1].map((n) => <option key={n} value={n}>{n} / 5</option>)}</select></label><label className="mt-3 block"><span className="field-label">Your review</span><textarea required minLength={5} maxLength={2000} rows={3} className="field" value={reviewText} onChange={(e) => setReviewText(e.target.value)} placeholder="Share your experience with this product…" /></label><div className="mt-3 flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={() => setReviewTarget(null)}>Cancel</button><button className="btn" disabled={busy}>{busy ? 'Publishing…' : 'Publish review'}</button></div></form>}
              </div>
            ) : orders.length ? <div className="grid gap-3">{orders.map((order) => <button key={order.id} onClick={() => openOrder(order)} className="panel flex flex-wrap items-center justify-between gap-4 p-5 text-left transition hover:border-neutral-600"><div><p className="font-bold">{order.business_name}</p><p className="mt-1 text-xs text-neutral-500">{order.reference_no} · {date(order.created_at)} · {(order.items || []).length} item(s)</p><div className="mt-2 flex flex-wrap gap-2"><Status value={order.transaction_status} /><Status value={order.payment_approval_status} /><Status value={order.fulfillment_status || 'NOT_STARTED'} /></div></div><div className="text-right"><p className="font-bold">{money(order.amount, order.default_currency)}</p><span className="text-xs text-saffron">View tracking ↗</span></div></button>)}</div> : <div className="panel p-8 text-center"><p className="font-semibold">No orders yet</p><p className="mt-2 text-sm text-neutral-500">Explore stores and your purchases will appear here.</p><button className="btn mt-4" onClick={() => { setStore(null); setTab('discover'); }}>Explore stores</button></div>}
          </section>
        )}
      </main>
    </div>
  );
}
