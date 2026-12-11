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
      setStores(result.data || []); setTab('discover');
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

  if (loading) return <div className="flex min-h-screen items-center justify-center text-neutral-400">Loading your shopping dashboard…</div>;

  return (
    <div className="min-h-screen bg-black text-white">
      <header className="sticky top-0 z-30 border-b border-neutral-800 bg-black/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <button className="text-xl font-extrabold" onClick={() => { setStore(null); setTab('discover'); }}>Karobar<span className="text-saffron">.</span><span className="ml-2 text-xs font-medium text-neutral-500">SHOPPER</span></button>
          <div className="flex items-center gap-2">
            <button className={tab === 'discover' || tab === 'store' ? 'rounded-lg bg-[#251a0b] px-3 py-2 text-sm text-saffron' : 'rounded-lg px-3 py-2 text-sm text-neutral-400 hover:bg-neutral-900'} onClick={() => { setStore(null); setTab('discover'); }}>Discover stores</button>
            <button className={tab === 'orders' ? 'rounded-lg bg-[#251a0b] px-3 py-2 text-sm text-saffron' : 'rounded-lg px-3 py-2 text-sm text-neutral-400 hover:bg-neutral-900'} onClick={() => { setStore(null); setSelectedOrder(null); setTab('orders'); }}>My orders</button>
            {supportEnabled && store && <button className={tab === 'support' ? 'rounded-lg bg-[#251a0b] px-3 py-2 text-sm text-saffron' : 'rounded-lg px-3 py-2 text-sm text-neutral-400 hover:bg-neutral-900'} onClick={() => setTab('support')}>Store support</button>}
            <button className="btn-secondary px-3 py-2 text-sm" onClick={() => signOut('login')}>Sign out</button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-7 sm:px-6">
        {error && <div role="alert" className="rounded-xl border border-red-900 bg-red-950/40 p-3 text-sm text-red-300">{error}<button className="float-right" onClick={() => setError('')}>×</button></div>}
        {notice && <div className="rounded-xl border border-emerald-900 bg-emerald-950/30 p-3 text-sm text-emerald-300">{notice}<button className="float-right" onClick={() => setNotice('')}>×</button></div>}

        {(tab === 'discover' || tab === 'store') && (
          <>
            <section className="overflow-hidden rounded-3xl border border-neutral-800 bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-[#35200a] via-[#101010] to-black p-6 sm:p-9">
              <p className="text-xs font-bold uppercase tracking-[.2em] text-saffron">Karobar marketplace</p>
              <div className="mt-3 flex flex-col justify-between gap-5 md:flex-row md:items-end">
                <div><h1 className="text-3xl font-extrabold sm:text-5xl">Find stores. Shop local.</h1><p className="mt-3 max-w-2xl text-sm text-neutral-300">Explore businesses that have opened their stores on Karobar, browse listings and track every order from your account.</p></div>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl border border-neutral-700 bg-black/40 px-3 py-3"><strong className="block text-xl">{dashboard.store_count || 0}</strong><span className="text-xs text-neutral-400">Stores</span></div>
                  <div className="rounded-xl border border-neutral-700 bg-black/40 px-3 py-3"><strong className="block text-xl">{dashboard.product_count || 0}</strong><span className="text-xs text-neutral-400">Listings</span></div>
                  <div className="rounded-xl border border-neutral-700 bg-black/40 px-3 py-3"><strong className="block text-xl">{dashboard.new_store_count || 0}</strong><span className="text-xs text-neutral-400">New in 30d</span></div>
                </div>
              </div>
            </section>

            {tab === 'discover' ? (
              <>
                <form onSubmit={searchStores} className="flex flex-col gap-2 sm:flex-row">
                  <input className="field flex-1" placeholder="Search stores, cities and descriptions…" value={query} onChange={(e) => setQuery(e.target.value)} />
                  <button className="btn" disabled={busy}>{busy ? 'Searching…' : 'Search stores'}</button>
                </form>
                <section className="space-y-4">
                  <div className="flex items-end justify-between gap-3"><div><h2 className="text-2xl font-bold">Explore businesses</h2><p className="mt-1 text-sm text-neutral-500">Only businesses with public stores enabled appear here.</p></div><span className="text-xs text-neutral-500">{stores.length} shown</span></div>
                  {stores.length ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {stores.map((item) => (
                      <article key={item.id} className="panel flex flex-col p-5">
                        <div className="flex items-start justify-between gap-3"><div><h3 className="text-lg font-bold">{item.display_name}</h3><p className="mt-1 text-xs text-saffron">{label(item.business_type)}</p></div><span className="rounded-lg bg-neutral-900 px-2 py-1 text-xs text-neutral-400">{item.product_count} listings</span></div>
                        <p className="mt-3 min-h-12 text-sm text-neutral-400">{item.public_description || 'Browse the store catalogue and discover available products.'}</p>
                        <div className="mt-4 flex items-center justify-between text-xs text-neutral-500"><span>{item.public_city || 'Pakistan'}</span><span>Registered {date(item.created_at)}</span></div>
                        <button className="btn mt-5 w-full" onClick={() => openStore(item)} disabled={busy}>Open store</button>
                      </article>
                    ))}
                  </div> : <div className="panel p-8 text-center text-sm text-neutral-500">No public stores found. Try another search.</div>}
                </section>
                <section className="panel p-5">
                  <h2 className="text-lg font-bold">Recently registered stores</h2><p className="mt-1 text-sm text-neutral-500">New businesses appear as soon as they enable their public store.</p>
                  <div className="mt-4 divide-y divide-neutral-800">
                    {(dashboard.recently_registered || []).map((item) => <button key={item.id} onClick={() => openStore(item)} className="flex w-full items-center justify-between gap-3 py-3 text-left hover:text-saffron"><span className="font-medium">{item.display_name}<span className="ml-2 text-xs text-neutral-500">{item.public_city}</span></span><span className="text-xs text-neutral-500">{date(item.created_at)} →</span></button>)}
                  </div>
                </section>
              </>
            ) : (
              <div className="grid items-start gap-6 lg:grid-cols-[1fr_360px]">
                <section className="space-y-4">
                  <div className="flex items-center gap-3"><button className="text-sm text-saffron hover:underline" onClick={() => { setStore(null); setTab('discover'); }}>← All stores</button><div><h2 className="text-3xl font-extrabold">{store?.display_name}</h2><p className="text-xs text-neutral-500">{store?.public_profile?.public_city || 'Pakistan'} · {label(store?.business_type)}</p></div></div>
                  {supportEnabled && <button type="button" className="btn-secondary w-full sm:w-auto" onClick={() => setTab('support')}>Ask this store’s support bot ↗</button>}
                  {store?.public_profile?.public_description && <p className="rounded-xl border border-neutral-800 bg-neutral-950 p-4 text-sm text-neutral-300">{store.public_profile.public_description}</p>}
                  {store?.public_profile?.public_website && <a className="text-sm text-saffron underline" href={store.public_profile.public_website} target="_blank" rel="noreferrer">Store website ↗</a>}
                  <div className="grid gap-4 sm:grid-cols-2">
                    {products.map((product) => (
                      <article key={product.id} className="panel overflow-hidden">
                        {imageUrls[product.id] ? <img src={imageUrls[product.id]} alt={product.name} className="h-44 w-full bg-neutral-950 object-contain" /> : <div className="flex h-36 items-center justify-center bg-neutral-950 text-4xl text-neutral-700">◇</div>}
                        <div className="p-4">
                          <p className="text-[10px] uppercase tracking-widest text-saffron">{product.category_name || 'Product'}</p><h3 className="mt-1 font-bold">{product.name}</h3>
                          <p className="mt-1 line-clamp-2 min-h-10 text-xs text-neutral-500">{product.description || product.sku}</p>
                          <div className="mt-3 flex items-center justify-between gap-2"><strong>{money(product.default_selling_price, store.default_currency)}</strong><span className="text-xs text-neutral-500">{product.track_inventory ? product.current_stock + ' ' + product.unit_code + ' available' : product.unit_code}</span></div>
                          <div className="mt-3 flex gap-2"><input aria-label={'Quantity for ' + product.name} type="number" min="0" max="9999" step={product.decimal_places > 0 ? 'any' : '1'} className="field w-24" value={cart[product.id] || ''} onChange={(e) => setQuantity(product.id, e.target.value)} placeholder="Qty" /><button className="btn flex-1" onClick={() => setQuantity(product.id, Math.max(1, cart[product.id] || 1))}>Add to cart</button></div>
                        </div>
                      </article>
                    ))}
                  </div>
                  {!products.length && <div className="panel p-8 text-center text-sm text-neutral-500">This store has not published any active products yet.</div>}
                </section>

                <aside className="panel space-y-4 p-5 lg:sticky lg:top-24">
                  <div className="flex items-center justify-between"><h3 className="text-lg font-bold">Your cart</h3><span className="text-xs text-neutral-500">{cartLines.length} items</span></div>
                  {cartLines.map((item) => <div key={item.id} className="flex items-center justify-between gap-3 border-b border-neutral-800 pb-3 text-sm"><div className="min-w-0"><p className="truncate font-medium">{item.name}</p><p className="text-xs text-neutral-500">{item.quantity} × {money(item.default_selling_price, store.default_currency)}</p></div><div className="text-right"><p>{money(item.lineTotal, store.default_currency)}</p><button className="text-xs text-red-400" onClick={() => setQuantity(item.id, 0)}>Remove</button></div></div>)}
                  <div className="flex justify-between border-t border-neutral-800 pt-3 font-bold"><span>Total</span><span className="text-saffron">{money(total, store.default_currency)}</span></div>
                  <form onSubmit={placeOrder} className="space-y-3">
                    <p className="text-xs text-neutral-400">Pay directly to one of the store’s receiving accounts, then attach your transaction screenshot. The order stays pending until the store verifies it.</p>
                    <label className="block"><span className="field-label">Store bank / wallet account *</span><select className="field" required value={paymentAccountId} onChange={(e) => setPaymentAccountId(e.target.value)}><option value="">Choose account…</option>{(store?.payment_accounts || []).map((account) => <option key={account.id} value={account.id}>{account.label} · {label(account.provider)}</option>)}</select></label>
                    {(store?.payment_accounts || []).filter((a) => a.id === paymentAccountId).map((account) => <div key={account.id} className="rounded-xl border border-neutral-800 bg-neutral-950 p-3 text-xs"><p className="font-semibold text-white">{account.account_title}</p><p className="mt-1 break-all text-saffron">{account.account_number}</p>{account.instructions && <p className="mt-2 text-neutral-400">{account.instructions}</p>}</div>)}
                    {!store?.payment_accounts?.length && <p className="rounded-lg border border-amber-900 bg-amber-950/30 p-3 text-xs text-amber-200">This store has not added a receiving account yet, so checkout is unavailable.</p>}
                    <label className="block"><span className="field-label">Payment screenshot *</span><input className="block w-full text-xs text-neutral-300 file:mr-3 file:rounded-lg file:border file:border-neutral-700 file:bg-neutral-900 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-saffron" type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => { const file = e.target.files?.[0]; if (file) uploadProof(file); }} /></label>
                    {proofName && <p className="text-xs text-emerald-300">Uploaded: {proofName}</p>}
                    <button className="btn w-full" disabled={busy || !cartLines.length || !paymentAccountId || !proofKey || !store?.payment_accounts?.length}>{busy ? 'Submitting…' : 'Place order'}</button>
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
