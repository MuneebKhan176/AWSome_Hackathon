import { useEffect, useRef, useState } from 'react';
import { api } from './api';

/* ── CONFIG: set these to your real public (no-login) endpoints ── */
const PRODUCTS_ROUTE = 'public/products';
const BUSINESSES_ROUTE = 'public/organizations';
const DISCOVER_HREF = '#discover';      // change to your marketplace route when it exists
const BUSINESSES_HREF = '#businesses';  // change to your business directory route

const pick = (o, keys) => keys.map((k) => o?.[k]).find((v) => v != null && v !== '');
const list = (r) => (Array.isArray(r) ? r : r?.products || r?.organizations || r?.items || r?.data || []);
const normProduct = (p) => ({
  id: pick(p, ['id', '_id']), name: pick(p, ['name', 'title']),
  price: pick(p, ['price', 'amount']), image: pick(p, ['image', 'image_url', 'photo']),
  store: pick(p, ['organization_name', 'store_name', 'business_name', 'organization']),
  category: pick(p, ['category_name', 'category']),
});
const normOrg = (o) => ({
  id: pick(o, ['id', '_id']), name: pick(o, ['name', 'organization_name', 'store_name']),
  image: pick(o, ['logo', 'logo_url', 'image', 'image_url']),
  about: pick(o, ['description', 'about', 'bio']), category: pick(o, ['category', 'industry', 'category_name']),
});

// Clearly labelled sample content, shown ONLY when the API is unreachable. No prices.
const SAMPLE_PRODUCTS = ['Product name', 'Product name', 'Product name', 'Product name', 'Product name'].map((name, i) => ({ id: i, name, store: 'Store name', category: 'Category' }));
const SAMPLE_ORGS = ['Business name', 'Business name', 'Business name'].map((name, i) => ({ id: i, name, about: 'Registered businesses appear here with their own store.', category: 'Category' }));

function useData(route, norm, sample) {
  const [state, setState] = useState({ items: [], live: false, loading: true });
  useEffect(() => {
    let on = true;
    api(route)
      .then((r) => { const items = list(r).map(norm).filter((x) => x.name); if (on) setState(items.length ? { items, live: true, loading: false } : { items: sample, live: false, loading: false }); })
      .catch(() => on && setState({ items: sample, live: false, loading: false }));
    return () => { on = false; };
  }, [route]);
  return state;
}

function Reveal({ children, className = '', delay = 0 }) {
  const ref = useRef(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => e.isIntersecting && (setSeen(true), io.disconnect()), { threshold: 0.12 });
    ref.current && io.observe(ref.current);
    return () => io.disconnect();
  }, []);
  return <div ref={ref} style={{ transitionDelay: `${delay}ms` }} className={`motion-safe:transition-all motion-safe:duration-700 ${seen ? 'opacity-100' : 'translate-y-4 opacity-0'} ${className}`}>{children}</div>;
}

const Img = ({ src, name, className = '' }) => {
  const [bad, setBad] = useState(false);
  return src && !bad
    ? <img src={src} alt={name} loading="lazy" onError={() => setBad(true)} className={`object-cover ${className}`} />
    : <div className={`flex items-center justify-center bg-neutral-900 text-3xl font-bold text-neutral-600 ${className}`} aria-hidden>{(name || '?')[0]}</div>;
};

const Heading = ({ title, text, center }) => (
  <div className={`mb-10 max-w-2xl ${center ? 'mx-auto text-center' : ''}`}>
    <h2 className="text-3xl font-extrabold tracking-tight md:text-5xl">{title}</h2>
    {text && <p className="mt-4 text-neutral-400">{text}</p>}
  </div>
);

const Section = ({ id, children, className = '' }) => <section id={id} className={`scroll-mt-20 py-16 md:py-24 ${className}`}><Reveal>{children}</Reveal></section>;

/* ── Navigation ── */
function Nav({ signedIn }) {
  const [solid, setSolid] = useState(false);
  const [open, setOpen] = useState(false);
  const [prog, setProg] = useState(0);
  const [cur, setCur] = useState('');
  useEffect(() => {
    const f = () => {
      setSolid(scrollY > 12);
      const h = document.documentElement.scrollHeight - innerHeight;
      setProg(h > 0 ? scrollY / h : 0);
      setCur(['faq', 'how', 'businesses', 'discover'].find((id) => document.getElementById(id)?.getBoundingClientRect().top < 140) || '');
    };
    f(); addEventListener('scroll', f, { passive: true });
    return () => removeEventListener('scroll', f);
  }, []);
  const links = [['Home', '#top'], ['Discover', '#discover'], ['Businesses', '#businesses'], ['How It Works', '#how'], ['FAQs', '#faq']];
  return (
    <header className={`fixed inset-x-0 top-0 z-50 transition ${solid || open ? 'border-b border-neutral-800 bg-black/90 backdrop-blur' : 'border-b border-transparent'}`}>
      <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
        <a href="#top" className="text-xl font-extrabold">Karobar<span className="text-saffron">.</span></a>
        <nav className="hidden items-center gap-7 text-sm text-neutral-300 md:flex">
          {links.map(([l, h]) => <a key={l} href={h} className={`transition hover:text-white ${h === '#' + cur ? 'text-white' : ''}`}>{l}</a>)}
        </nav>
        <div className="hidden items-center gap-3 md:flex">
          {!signedIn && <a href="#login" className="text-sm text-neutral-300 hover:text-white">Login</a>}
          <a className="btn !py-2 text-sm" href={signedIn ? '#dashboard' : '#signup'}>{signedIn ? 'Open dashboard' : 'Get Started'}</a>
        </div>
        <button className="md:hidden" aria-label="Menu" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Close' : 'Menu'}</button>
      </div>
      <div className="absolute inset-x-0 bottom-0 h-px origin-left bg-saffron" style={{ transform: `scaleX(${prog})` }} />
      {open && (
        <div className="flex flex-col gap-4 px-6 pb-6 md:hidden" onClick={() => setOpen(false)}>
          {links.map(([l, h]) => <a key={l} href={h}>{l}</a>)}
          {!signedIn && <a href="#login">Login</a>}
          <a className="btn" href={signedIn ? '#dashboard' : '#signup'}>{signedIn ? 'Open dashboard' : 'Get Started'}</a>
        </div>
      )}
    </header>
  );
}

/* ── Product card + carousel ── */
const Price = ({ v }) => (v == null ? null : <span className="font-bold text-saffron">{typeof v === 'number' || /^\d/.test(v) ? `Rs ${Number(v).toLocaleString()}` : v}</span>);

function ProductCard({ p, live }) {
  return (
    <article className="group w-64 shrink-0 snap-start overflow-hidden rounded-2xl border border-neutral-800 bg-[#101010] transition duration-300 hover:-translate-y-1 hover:border-neutral-600 hover:shadow-xl hover:shadow-black/50 sm:w-72">
      <div className="overflow-hidden"><Img src={p.image} name={p.name} className="aspect-[4/3] w-full transition duration-500 group-hover:scale-105" /></div>
      <div className="p-4">
        <p className="text-xs text-neutral-500">{p.category}</p>
        <h3 className="mt-1 truncate font-semibold">{p.name}</h3>
        <div className="mt-3 flex items-center justify-between text-sm">
          <span className="truncate text-neutral-400">{p.store}</span>
          {live ? <Price v={p.price} /> : <span className="text-xs text-neutral-600">Sample</span>}
        </div>
      </div>
    </article>
  );
}

function Carousel({ items, live }) {
  const ref = useRef(null);
  const paused = useRef(false);
  const [pct, setPct] = useState(0);
  const step = (dir) => {
    const el = ref.current; if (!el) return;
    const w = el.firstElementChild?.getBoundingClientRect().width + 16 || 300;
    const end = el.scrollLeft + el.clientWidth >= el.scrollWidth - 4;
    if (dir > 0 && end) el.scrollTo({ left: 0, behavior: 'smooth' });
    else el.scrollBy({ left: dir * w, behavior: 'smooth' });
  };
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const t = setInterval(() => !paused.current && !document.hidden && step(1), 3500);
    return () => clearInterval(t);
  }, []);
  const hold = (v) => () => { paused.current = v; };
  return (
    <div onMouseEnter={hold(true)} onMouseLeave={hold(false)} onFocus={hold(true)} onBlur={hold(false)} onTouchStart={hold(true)} onTouchEnd={() => setTimeout(hold(false), 4000)}>
      <div ref={ref} className="no-scrollbar flex snap-x snap-mandatory gap-4 overflow-x-auto scroll-smooth pb-2" tabIndex={0} aria-label="Products" onScroll={(e) => { const t = e.currentTarget; setPct(t.scrollLeft / Math.max(1, t.scrollWidth - t.clientWidth)); }}>
        {items.map((p, i) => <ProductCard key={p.id ?? i} p={p} live={live} />)}
      </div>
      <div className="mt-4 h-0.5 rounded bg-neutral-800"><div className="h-full w-1/4 rounded bg-saffron" style={{ marginLeft: `${pct * 75}%` }} /></div>
      <div className="mt-4 flex items-center justify-between">
        <p className="text-xs text-neutral-500">{live ? 'Live products from registered stores.' : 'Sample layout. Live products could not be loaded.'}</p>
        <div className="flex gap-2">
          <button className="btn-secondary !px-3.5 !py-2" aria-label="Previous" onClick={() => step(-1)}>‹</button>
          <button className="btn-secondary !px-3.5 !py-2" aria-label="Next" onClick={() => step(1)}>›</button>
        </div>
      </div>
    </div>
  );
}

/* ── Hero visual: tabbed marketplace preview ── */
function HeroVisual({ products, orgs, live }) {
  const [tab, setTab] = useState('products');
  const [auto, setAuto] = useState(true);
  useEffect(() => {
    if (!auto) return undefined;
    const t = setInterval(() => setTab((x) => (x === 'products' ? 'businesses' : 'products')), 5000);
    return () => clearInterval(t);
  }, [auto]);
  const shown = (tab === 'products' ? products : orgs).slice(0, 4);
  return (
    <div style={{ animationDelay: '200ms' }} className="rise panel p-4 shadow-2xl shadow-black/60" aria-label="Marketplace preview">
      <div className="seg mb-4">
        {['products', 'businesses'].map((t) => <button key={t} className={`seg-btn capitalize ${tab === t ? 'active' : ''}`} onClick={() => { setTab(t); setAuto(false); }}>{t}</button>)}
      </div>
      <div key={tab} className="fade-in grid grid-cols-2 gap-3">
        {shown.map((x, i) => (
          <div key={x.id ?? i} style={{ animationDelay: `${i * 90}ms` }} className="rise overflow-hidden rounded-xl border border-neutral-800 bg-black transition hover:border-neutral-600">
            <Img src={x.image} name={x.name} className="aspect-[4/3] w-full" />
            <div className="p-3">
              <p className="truncate text-sm font-semibold">{x.name}</p>
              <p className="truncate text-xs text-neutral-500">{x.store || x.category}</p>
            </div>
          </div>
        ))}
      </div>
      {!live && <p className="mt-3 text-xs text-neutral-600">Sample layout.</p>}
    </div>
  );
}

const ICON = { Discover: 'M21 21l-4.3-4.3M11 18a7 7 0 100-14 7 7 0 000 14z', Shop: 'M6 7h12l-1 13H7L6 7zm3 0a3 3 0 016 0', Connect: 'M4 5h16v11H9l-5 4V5z' };

/* ── Owner features with dashboard preview ── */
const FEATURES = [
  ['Register an organization', 'Create your business profile and get discovered.'],
  ['Open an independent store', 'Your own storefront inside the marketplace.'],
  ['Organize categories', 'Group products so customers find them fast.'],
  ['Manage product listings', 'Add, edit, and price your products.'],
  ['Manage customer orders', 'Track every order from one place.'],
  ['Message other businesses', 'Talk directly with other business owners.'],
  ['Access business support', 'Get help when something is unclear.'],
];

function OwnerFeatures() {
  const [i, setI] = useState(0);
  return (
    <div className="grid items-center gap-10 md:grid-cols-2">
      <ul className="space-y-2">
        {FEATURES.map(([t, d], n) => (
          <li key={t}>
            <button onClick={() => setI(n)} aria-pressed={n === i} className={`w-full rounded-xl border px-4 py-3 text-left transition ${n === i ? 'border-saffron/50 bg-[#1a1209]' : 'border-neutral-800 hover:border-neutral-600'}`}>
              <span className="font-semibold">{t}</span>
              {n === i && <span className="fade-in mt-1 block text-sm text-neutral-400">{d}</span>}
            </button>
          </li>
        ))}
      </ul>
      <div className="panel p-5">
        <div className="mb-4 flex gap-1.5"><i className="h-2.5 w-2.5 rounded-full bg-neutral-700" /><i className="h-2.5 w-2.5 rounded-full bg-neutral-700" /><i className="h-2.5 w-2.5 rounded-full bg-neutral-700" /></div>
        <div key={i} className="fade-in">
          <p className="text-lg font-bold">{FEATURES[i][0]}</p>
          <div className="mt-4 space-y-2">
            {[70, 55, 85, 40].map((w, n) => (
              <div key={n} className="flex items-center gap-3 rounded-lg border border-neutral-800 p-3">
                <div className="h-8 w-8 rounded-md bg-neutral-800" />
                <div className="flex-1 space-y-1.5"><div className="h-2 rounded bg-neutral-700" style={{ width: `${w}%` }} /><div className="h-2 w-1/3 rounded bg-neutral-800" /></div>
              </div>
            ))}
          </div>
          <p className="mt-4 text-xs text-neutral-600">Illustrative interface.</p>
        </div>
      </div>
    </div>
  );
}

/* ── B2B messenger preview (business owners only) ── */
function Messenger() {
  const [msgs, setMsgs] = useState([{ me: false, t: 'Hello, do you supply in bulk?' }, { me: true, t: 'Yes, send me the details.' }]);
  const [v, setV] = useState('');
  const [typing, setTyping] = useState(false);
  const box = useRef(null);
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight, behavior: 'smooth' }); }, [msgs, typing]);
  const send = (e) => { e.preventDefault(); if (!v.trim()) return; setMsgs((m) => [...m, { me: true, t: v.trim() }]); setV(''); setTyping(true); setTimeout(() => { setMsgs((m) => [...m, { me: false, t: 'Thanks, I will get back to you shortly.' }]); setTyping(false); }, 1400); };
  return (
    <div className="panel mx-auto w-full max-w-md overflow-hidden">
      <div className="border-b border-neutral-800 px-4 py-3 text-sm font-semibold">Business messenger <span className="ml-2 text-xs font-normal text-neutral-500">Business owners only</span></div>
      <div ref={box} className="h-56 space-y-2 overflow-y-auto p-4">
        {msgs.map((m, n) => <p key={n} className={`fade-in w-fit max-w-[80%] rounded-2xl px-3.5 py-2 text-sm ${m.me ? 'ml-auto bg-saffron text-black' : 'bg-neutral-800'}`}>{m.t}</p>)}
        {typing && <p className="fade-in flex w-fit gap-1 rounded-2xl bg-neutral-800 px-4 py-3" aria-label="Typing">{[0, 1, 2].map((d) => <i key={d} className="dot h-1.5 w-1.5 rounded-full bg-neutral-400" style={{ animationDelay: `${d * 0.2}s` }} />)}</p>}
      </div>
      <form onSubmit={send} className="flex gap-2 border-t border-neutral-800 p-3">
        <input className="field !py-2" value={v} onChange={(e) => setV(e.target.value)} placeholder="Try typing a message" maxLength={120} />
        <button className="btn !py-2">Send</button>
      </form>
    </div>
  );
}

/* ── Customer journey ── */
const JOURNEY = [
  ['Register', 'Create your own customer account.'], ['Discover', 'Explore registered organizations.'], ['Visit a store', 'Open an individual business store.'],
  ['View details', 'Check product details before you decide.'], ['Purchase', 'Buy the products you want.'], ['Review', 'Share feedback on what you bought.'],
];

function Journey() {
  const [i, setI] = useState(0);
  return (
    <div>
      <div className="no-scrollbar flex gap-2 overflow-x-auto pb-2" role="tablist">
        {JOURNEY.map(([t], n) => (
          <button key={t} role="tab" aria-selected={n === i} onClick={() => setI(n)} className={`shrink-0 rounded-full border px-4 py-2 text-sm transition ${n === i ? 'border-saffron bg-saffron font-bold text-black' : 'border-neutral-800 text-neutral-400 hover:text-white'}`}>{t}</button>
        ))}
      </div>
      <div className="panel mt-5 p-8" role="tabpanel">
        <div key={i} className="fade-in">
          <p className="text-sm text-neutral-500">Step {i + 1} of {JOURNEY.length}</p>
          <p className="mt-2 text-2xl font-bold">{JOURNEY[i][0]}</p>
          <p className="mt-2 text-neutral-400">{JOURNEY[i][1]}</p>
          <div className="mt-6 h-1.5 overflow-hidden rounded bg-neutral-800"><div className="h-full bg-saffron transition-all duration-500" style={{ width: `${((i + 1) / JOURNEY.length) * 100}%` }} /></div>
        </div>
      </div>
    </div>
  );
}

/* ── FAQ ── */
const FAQS = [
  ['Who is Karobar designed for?', 'Karobar is designed for businesses looking to establish an online presence and customers looking to discover and purchase products from registered businesses.'],
  ['What can businesses do on Karobar?', 'Businesses can register organizations, establish stores, manage categories and product listings, handle customer orders, and communicate with other business owners.'],
  ['Can customers discover businesses independently?', 'Yes. Customers can explore registered organizations, visit their stores, browse products, and make purchases.'],
  ['Can customers create accounts?', 'Yes. Customers can register independently and access their own customer dashboard.'],
  ['Can customers review products?', 'Yes. Customers can share reviews and feedback on products after purchasing.'],
  ['Does Karobar provide business communication?', 'Yes. Karobar includes a dedicated messaging system for communication between business owners.'],
  ['What support services does Karobar provide?', 'Karobar provides platform support through its existing support system, including its AI-powered assistant where available.'],
  ['Is Karobar only for large organizations?', 'No. Businesses of different sizes can use the platform, subject to its registration requirements.'],
];

function Faq() {
  const [open, setOpen] = useState(0);
  return (
    <div className="mx-auto max-w-3xl divide-y divide-neutral-800 rounded-2xl border border-neutral-800">
      {FAQS.map(([q, a], n) => (
        <div key={q}>
          <button className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left font-semibold" aria-expanded={open === n} onClick={() => setOpen(open === n ? -1 : n)}>
            {q}<span className={`text-saffron transition-transform ${open === n ? 'rotate-45' : ''}`}>+</span>
          </button>
          <div className={`grid transition-all duration-300 ${open === n ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
            <p className="overflow-hidden px-5 text-neutral-400"><span className="block pb-4">{a}</span></p>
          </div>
        </div>
      ))}
    </div>
  );
}

/* ── Support preview (canned answers from the FAQ; not the live assistant) ── */
function SupportPreview() {
  const [q, setQ] = useState(null);
  const chips = [1, 3, 6];
  return (
    <div className="panel mx-auto w-full max-w-md p-4">
      <p className="mb-3 text-sm font-semibold">Support preview</p>
      <div className="flex flex-wrap gap-2">
        {chips.map((c) => <button key={c} onClick={() => setQ(c)} className={`rounded-full border px-3 py-1.5 text-xs transition ${q === c ? 'border-saffron text-saffron' : 'border-neutral-700 text-neutral-300 hover:border-neutral-500'}`}>{FAQS[c][0]}</button>)}
      </div>
      <div className="mt-4 min-h-[88px] rounded-xl bg-neutral-900 p-4 text-sm text-neutral-300">
        {q == null ? 'Pick a question to see an example answer.' : <span key={q} className="fade-in block">{FAQS[q][1]}</span>}
      </div>
    </div>
  );
}

/* ── Page ── */
export default function Landing({ signedIn }) {
  const products = useData(PRODUCTS_ROUTE, normProduct, SAMPLE_PRODUCTS);
  const orgs = useData(BUSINESSES_ROUTE, normOrg, SAMPLE_ORGS);
  const reg = signedIn ? '#dashboard' : '#signup';

  return (
    <div id="top">
      <style>{`.no-scrollbar{scrollbar-width:none}.no-scrollbar::-webkit-scrollbar{display:none}html{scroll-behavior:smooth}@keyframes rise{from{opacity:0;transform:translateY(18px)}to{opacity:1;transform:none}}.rise{animation:rise .8s cubic-bezier(.2,.7,.2,1) both}@keyframes dot{0%,80%,100%{opacity:.25}40%{opacity:1}}.dot{animation:dot 1.2s infinite}.btn:hover,.btn-secondary:hover{transform:translateY(-1px)}@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}.rise,.dot{animation:none}}`}</style>
      <Nav signedIn={signedIn} />
      <main className="mx-auto max-w-6xl px-6">
        <section className="grid items-center gap-12 pb-12 pt-32 md:grid-cols-2 md:pt-40">
          <div>
            <h1 className="rise text-balance text-5xl font-extrabold leading-[1.02] tracking-tight md:text-7xl">Where Businesses Meet Opportunities.</h1>
            <p style={{ animationDelay: '120ms' }} className="rise mt-6 max-w-md text-lg text-neutral-400">Discover businesses, explore products, and build meaningful commercial connections, all in one place.</p>
            <div style={{ animationDelay: '240ms' }} className="rise mt-8 flex flex-wrap gap-3">
              <a className="btn" href={DISCOVER_HREF}>Explore Marketplace</a>
              <a className="btn-secondary" href={reg}>Register Your Business</a>
            </div>
          </div>
          <HeroVisual products={products.items} orgs={orgs.items} live={products.live && orgs.live} />
        </section>

        <Section id="discover">
          <Heading title="Products from real stores." text="Browse what registered businesses are selling right now." />
          <Carousel items={products.items} live={products.live} />
        </Section>

        <Section id="businesses">
          <Heading title="Discover businesses on your own." text="Every registered business has its own store. Visit it, browse, and buy." />
          <div className="grid gap-4 md:grid-cols-3">
            {orgs.items.slice(0, 3).map((o, i) => (
              <Reveal key={o.id ?? i} delay={i * 120} className="h-full"><article className="flex h-full flex-col rounded-2xl border border-neutral-800 bg-[#101010] p-5 transition hover:border-neutral-600">
                <div className="flex items-center gap-3">
                  <Img src={o.image} name={o.name} className="h-12 w-12 rounded-xl" />
                  <div className="min-w-0"><h3 className="truncate font-semibold">{o.name}</h3><p className="text-xs text-neutral-500">{o.category}</p></div>
                </div>
                <p className="mt-4 line-clamp-3 flex-1 text-sm text-neutral-400">{o.about}</p>
                <a className="btn-secondary mt-5 !py-2 text-sm" href={BUSINESSES_HREF}>Explore Store</a>
              </article></Reveal>
            ))}
          </div>
          {!orgs.live && <p className="mt-4 text-xs text-neutral-500">Sample layout. Live businesses could not be loaded.</p>}
        </Section>

        <Section id="how">
          <Heading title="How Karobar works" center />
          <div className="grid gap-4 md:grid-cols-3">
            {[['01', 'Discover', 'Explore registered organizations and their stores.'], ['02', 'Shop', 'Browse products, purchase items, and share reviews.'], ['03', 'Connect', 'Businesses communicate and establish commercial relationships.']].map(([n, t, d]) => (
              <div key={n} className="group rounded-2xl border border-neutral-800 p-6 transition duration-300 hover:-translate-y-1 hover:border-saffron/50">
                <div className="flex items-center justify-between"><svg viewBox="0 0 24 24" aria-hidden className="h-11 w-11 rounded-xl border border-neutral-800 p-2.5 text-saffron transition duration-300 group-hover:scale-110 group-hover:border-saffron/50" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={ICON[t]} /></svg><span className="text-2xl font-extrabold text-neutral-700 transition group-hover:text-saffron">{n}</span></div>
                <h3 className="mt-6 text-xl font-bold">{t}</h3>
                <p className="mt-2 text-sm text-neutral-400">{d}</p>
              </div>
            ))}
          </div>
        </Section>

        <Section id="owners">
          <Heading title="Everything a business needs to sell online." />
          <OwnerFeatures />
        </Section>

        <Section id="messenger">
          <div className="grid items-center gap-10 md:grid-cols-2">
            <div>
              <h2 className="text-3xl font-extrabold tracking-tight md:text-5xl">Better Connections. Better Business.</h2>
              <p className="mt-4 max-w-md text-neutral-400">Connect and communicate directly with other businesses through Karobar's dedicated business messenger.</p>
            </div>
            <Messenger />
          </div>
        </Section>

        <Section id="customers">
          <Heading title="Everything You Need to Shop Smarter." />
          <Journey />
        </Section>

        <Section id="support">
          <div className="grid items-center gap-10 md:grid-cols-2">
            <div>
              <h2 className="text-3xl font-extrabold tracking-tight md:text-5xl">Need Help? We've Got You.</h2>
              <p className="mt-4 max-w-md text-neutral-400">Reach platform support, including the AI-powered assistant where available.</p>
            </div>
            <SupportPreview />
          </div>
        </Section>

        <Section id="faq">
          <Heading title="Frequently asked questions" center />
          <Faq />
        </Section>

        <Section id="cta">
          <div className="rounded-3xl border border-neutral-800 bg-[#101010] px-6 py-16 text-center">
            <h2 className="mx-auto max-w-2xl text-3xl font-extrabold tracking-tight md:text-5xl">Your Business Deserves a Bigger Marketplace.</h2>
            <p className="mt-4 text-neutral-400">Start discovering opportunities and connecting with the right people.</p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <a className="btn" href={DISCOVER_HREF}>Explore Karobar</a>
              <a className="btn-secondary" href={reg}>Register Your Business</a>
            </div>
          </div>
        </Section>
      </main>

      <footer className="border-t border-neutral-900">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-6 py-10 md:flex-row md:items-center md:justify-between">
          <b className="text-lg">Karobar<span className="text-saffron">.</span></b>
          <nav className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-neutral-400">
            {[['Discover', DISCOVER_HREF], ['Businesses', BUSINESSES_HREF], ['Customer Access', '#signup'], ['Business Registration', '#signup'], ['FAQs', '#faq'], ['Support', '#support']].map(([l, h]) => <a key={l} href={h} className="hover:text-white">{l}</a>)}
          </nav>
          <p className="text-xs text-neutral-600">© {new Date().getFullYear()} Karobar</p>
        </div>
      </footer>
    </div>
  );
}