import { useEffect, useRef, useState } from 'react';
import { api } from './api';

const BUSINESSES_ROUTE = 'public/organizations';
const BUSINESSES_HREF = '#businesses';

const pick = (object, keys) => keys.map((key) => object?.[key]).find((value) => value != null && value !== '');

const getBusinessRows = (response) => {
  if (Array.isArray(response)) return response;
  return [
    response?.organizations,
    response?.data?.organizations,
    response?.businesses,
    response?.items,
    response?.data,
  ].find(Array.isArray) || [];
};

const normalizeBusiness = (business) => ({
  id: pick(business, ['id', '_id']),
  name: pick(business, ['name', 'organization_name', 'store_name', 'business_name']),
  image: pick(business, ['logo_url', 'logo', 'image_url', 'image']),
  about: pick(business, ['description', 'about', 'bio']),
  category: pick(business, ['category', 'industry', 'category_name']),
});

function useBusinesses() {
  const [state, setState] = useState({ items: [], live: false, loading: true });

  useEffect(() => {
    let active = true;

    api(BUSINESSES_ROUTE)
      .then((response) => {
        const items = getBusinessRows(response).map(normalizeBusiness).filter((business) => business.name);
        if (active) {
          setState({ items, live: true, loading: false });
        }
      })
      .catch(() => {
        if (active) setState({ items: [], live: false, loading: false });
      });

    return () => { active = false; };
  }, []);

  return state;
}

function Reveal({ children, className = '', delay = 0 }) {
  const ref = useRef(null);
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element || !('IntersectionObserver' in window)) {
      setSeen(true);
      return undefined;
    }

    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setSeen(true);
        observer.disconnect();
      }
    }, { threshold: 0.12 });

    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      style={{ transitionDelay: delay + 'ms' }}
      className={'motion-safe:transition-all motion-safe:duration-700 ' + (seen ? 'translate-y-0 opacity-100 ' : 'translate-y-4 opacity-0 ') + className}
    >
      {children}
    </div>
  );
}

function BusinessMark({ name, image, className = '' }) {
  const [imageFailed, setImageFailed] = useState(false);
  const initials = (name || 'K').trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();

  if (image && !imageFailed) {
    return (
      <img
        src={image}
        alt={name || 'Business'}
        loading="lazy"
        onError={() => setImageFailed(true)}
        className={'object-cover ' + className}
      />
    );
  }

  return (
    <div className={'flex items-center justify-center bg-[#20180d] font-extrabold text-saffron ' + className} aria-hidden="true">
      {initials || 'K'}
    </div>
  );
}

function Heading({ eyebrow, title, text, center = false }) {
  return (
    <div className={'mb-8 max-w-2xl ' + (center ? 'mx-auto text-center' : '')}>
      {eyebrow && <p className="mb-3 text-xs font-bold uppercase tracking-[.22em] text-saffron">{eyebrow}</p>}
      <h2 className="text-3xl font-extrabold tracking-tight md:text-5xl">{title}</h2>
      {text && <p className="mt-4 max-w-xl text-sm leading-7 text-neutral-400 md:text-base">{text}</p>}
    </div>
  );
}

const Section = ({ id, children, className = '' }) => (
  <section id={id} className={'scroll-mt-24 py-14 md:py-20 ' + className}>
    <Reveal>{children}</Reveal>
  </section>
);

function Nav({ signedIn }) {
  const [solid, setSolid] = useState(false);
  const [open, setOpen] = useState(false);
  const [progress, setProgress] = useState(0);
  const [current, setCurrent] = useState('');

  useEffect(() => {
    const update = () => {
      setSolid(window.scrollY > 12);
      const height = document.documentElement.scrollHeight - window.innerHeight;
      setProgress(height > 0 ? window.scrollY / height : 0);
      setCurrent(['faq', 'how', 'owners', 'businesses'].find((id) => (
        document.getElementById(id)?.getBoundingClientRect().top < 140
      )) || '');
    };

    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);

  const links = [
    ['Home', '#top'],
    ['Businesses', '#businesses'],
    ['For Businesses', '#owners'],
    ['How It Works', '#how'],
    ['FAQs', '#faq'],
  ];

  return (
    <header className={'fixed inset-x-0 top-0 z-50 border-b transition-colors duration-300 ' + (solid || open ? 'border-neutral-800 bg-black/95 backdrop-blur' : 'border-transparent bg-black/50')}>
      <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4 md:px-6">
        <a href="#top" className="text-xl font-extrabold tracking-tight">Karobar<span className="text-saffron">.</span></a>

        <nav className="hidden items-center gap-7 text-sm text-neutral-400 md:flex" aria-label="Main navigation">
          {links.map(([label, href]) => (
            <a key={label} href={href} className={'transition-colors hover:text-white ' + (href === '#' + current ? 'text-white' : '')}>
              {label}
            </a>
          ))}
        </nav>

        <div className="hidden items-center gap-4 md:flex">
          {!signedIn && <a href="#login" className="text-sm text-neutral-400 transition hover:text-white">Login</a>}
          <a className="btn !px-4 !py-2 text-sm" href={signedIn ? '#dashboard' : '#signup'}>
            {signedIn ? 'Open dashboard' : 'Get started'}
          </a>
        </div>

        <button
          type="button"
          className="rounded-lg border border-neutral-800 px-3 py-2 text-sm md:hidden"
          aria-label="Toggle navigation"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          {open ? 'Close' : 'Menu'}
        </button>
      </div>

      <div className="absolute inset-x-0 bottom-0 h-px origin-left bg-saffron" style={{ transform: 'scaleX(' + progress + ')' }} />

      {open && (
        <nav className="flex flex-col gap-4 border-t border-neutral-900 bg-black px-5 py-5 md:hidden" aria-label="Mobile navigation">
          {links.map(([label, href]) => (
            <a key={label} href={href} onClick={() => setOpen(false)} className="text-sm text-neutral-300 hover:text-white">
              {label}
            </a>
          ))}
          {!signedIn && <a href="#login" onClick={() => setOpen(false)} className="text-sm text-neutral-300">Login</a>}
          <a className="btn" href={signedIn ? '#dashboard' : '#signup'} onClick={() => setOpen(false)}>
            {signedIn ? 'Open dashboard' : 'Get started'}
          </a>
        </nav>
      )}
    </header>
  );
}

/* Mouse-drag rail with native touch scrolling and keyboard/arrow controls. */
function DragRail({ children, label }) {
  const railRef = useRef(null);
  const dragRef = useRef({ active: false, startX: 0, startLeft: 0, moved: false });
  const suppressClickRef = useRef(false);
  const [dragging, setDragging] = useState(false);
  const [progress, setProgress] = useState(0);

  const moveByCard = (direction) => {
    const rail = railRef.current;
    if (!rail) return;
    const firstCard = rail.firstElementChild;
    const distance = firstCard ? firstCard.getBoundingClientRect().width + 16 : rail.clientWidth * 0.8;
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    rail.scrollBy({ left: direction * distance, behavior: reduceMotion ? 'auto' : 'smooth' });
  };

  useEffect(() => {
    const move = (event) => {
      const drag = dragRef.current;
      if (!drag.active || !railRef.current) return;

      const delta = event.clientX - drag.startX;
      if (Math.abs(delta) > 5) drag.moved = true;
      if (drag.moved) {
        railRef.current.scrollLeft = drag.startLeft - delta;
        event.preventDefault();
      }
    };

    const finish = () => {
      const drag = dragRef.current;
      if (!drag.active) return;
      drag.active = false;
      setDragging(false);

      if (drag.moved) {
        suppressClickRef.current = true;
        window.setTimeout(() => { suppressClickRef.current = false; }, 120);
      }
      drag.moved = false;
    };

    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', finish);
    return () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', finish);
    };
  }, []);

  const startDrag = (event) => {
    if (event.button !== 0) return;
    const rail = railRef.current;
    if (!rail) return;

    dragRef.current = {
      active: true,
      startX: event.clientX,
      startLeft: rail.scrollLeft,
      moved: false,
    };
    setDragging(true);
  };

  const handleScroll = () => {
    const rail = railRef.current;
    if (!rail) return;
    const max = rail.scrollWidth - rail.clientWidth;
    setProgress(max > 0 ? rail.scrollLeft / max : 0);
  };

  const handleClickCapture = (event) => {
    if (!suppressClickRef.current) return;
    event.preventDefault();
    event.stopPropagation();
    suppressClickRef.current = false;
  };

  const handleKeyDown = (event) => {
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      moveByCard(1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      moveByCard(-1);
    }
  };

  return (
    <div className="min-w-0">
      <div
        ref={railRef}
        role="region"
        aria-roledescription="carousel"
        aria-label={label}
        tabIndex={0}
        onMouseDown={startDrag}
        onClickCapture={handleClickCapture}
        onKeyDown={handleKeyDown}
        onScroll={handleScroll}
        className={'drag-rail no-scrollbar flex gap-4 overflow-x-auto pb-3 outline-none focus-visible:ring-1 focus-visible:ring-saffron/50 ' + (dragging ? 'is-dragging' : '')}
      >
        {children}
      </div>

      <div className="mt-3 flex items-center justify-between gap-4">
        <p className="text-[11px] text-neutral-600">Drag to explore <span className="text-neutral-500">·</span> Swipe on touchscreens</p>
        <div className="flex shrink-0 items-center gap-2">
          <button type="button" className="btn-secondary !h-9 !w-9 !p-0 text-lg" aria-label={'Scroll ' + label + ' left'} onClick={() => moveByCard(-1)}>‹</button>
          <button type="button" className="btn-secondary !h-9 !w-9 !p-0 text-lg" aria-label={'Scroll ' + label + ' right'} onClick={() => moveByCard(1)}>›</button>
        </div>
      </div>
      <div className="mt-3 h-px overflow-hidden rounded-full bg-neutral-900">
        <div className="h-full bg-saffron transition-[width] duration-150" style={{ width: (progress * 100) + '%' }} />
      </div>
    </div>
  );
}

function HeroVisual({ businesses, live, loading }) {
  const featured = businesses[0] || null;
  const supporting = businesses.slice(1, 3);

  return (
    <div className="relative mx-auto w-full max-w-xl">
      <div className="absolute -left-4 top-12 hidden h-24 w-24 rounded-2xl border border-neutral-800 md:block" />
      <div className="absolute -bottom-4 right-8 hidden h-20 w-20 rounded-full border border-neutral-800 md:block" />

      <div className="panel relative overflow-hidden p-5 shadow-2xl shadow-black/50 sm:p-7">
        <div className="flex items-center justify-between border-b border-neutral-800 pb-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[.22em] text-neutral-500">Karobar directory</p>
            <p className="mt-1 text-sm font-semibold text-white">Independent businesses</p>
          </div>
          <span className="rounded-full border border-neutral-800 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-neutral-400">
            {loading ? 'Loading' : live ? (businesses.length ? 'Live directory' : 'No listings') : 'Unavailable'}
          </span>
        </div>

        {featured ? (
          <div className="mt-6 rounded-2xl border border-neutral-800 bg-[#090909] p-4 sm:p-5">
            <div className="flex items-center gap-4">
              <BusinessMark name={featured.name} image={featured.image} className="h-14 w-14 shrink-0 rounded-xl text-xl" />
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-bold uppercase tracking-[.18em] text-saffron">Registered business</p>
                <h3 className="mt-1 truncate text-lg font-bold">{featured.name}</h3>
                <p className="mt-1 truncate text-xs text-neutral-500">{featured.category || 'Business'}</p>
              </div>
              <span className="text-xl text-saffron" aria-hidden="true">↗</span>
            </div>
            {featured.about && <p className="mt-5 line-clamp-2 text-sm leading-6 text-neutral-400">{featured.about}</p>}
            <div className="mt-5 flex items-center justify-between border-t border-neutral-800 pt-4 text-xs">
              <span className="text-neutral-500">Business profile</span>
              <span className="font-semibold text-saffron">Explore directory</span>
            </div>
          </div>
        ) : (
          <div className="mt-6 flex min-h-[190px] flex-col justify-center rounded-2xl border border-dashed border-neutral-800 bg-[#090909] p-6">
            <p className="text-xs font-bold uppercase tracking-[.18em] text-neutral-500">
              {loading ? 'Loading directory' : live ? 'Directory is empty' : 'Directory unavailable'}
            </p>
            <p className="mt-3 text-lg font-semibold text-white">
              {loading ? 'Finding registered businesses…' : live ? 'No businesses listed yet.' : 'Business listings could not be loaded.'}
            </p>
            <p className="mt-2 text-sm leading-6 text-neutral-500">
              {loading ? 'Business profiles will appear here.' : live ? 'Registered organizations will appear here when they are available.' : 'Please try again later.'}
            </p>
          </div>
        )}

        <div className="mt-3 grid grid-cols-2 gap-3">
          {supporting.length ? supporting.map((business, index) => (
            <div key={business.id || business.name} className="flex min-w-0 items-center gap-3 rounded-xl border border-neutral-800 bg-[#0b0b0b] p-3">
              <BusinessMark name={business.name} image={business.image} className="h-9 w-9 shrink-0 rounded-lg text-xs" />
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold">{business.name}</p>
                <p className="mt-1 truncate text-[10px] text-neutral-600">{business.category || 'Business'}</p>
              </div>
            </div>
          )) : (
            <div className="col-span-2 rounded-xl border border-dashed border-neutral-800 p-4 text-center text-xs text-neutral-500">
              Registered business profiles appear here.
            </div>
          )}
        </div>
      </div>
      <div className="relative mt-4 flex items-center justify-between px-1 text-[11px] text-neutral-600">
        <span>One directory. Independent stores.</span>
        <span>{businesses.length} {businesses.length === 1 ? 'business' : 'businesses'} shown</span>
      </div>
    </div>
  );
}

const FEATURES = [
  { number: '01', label: 'Get started', title: 'Register an organization', description: 'Set up your business identity and make it discoverable.' },
  { number: '02', label: 'Your storefront', title: 'Open an independent store', description: 'Give customers a dedicated place to find your business.' },
  { number: '03', label: 'Stay organized', title: 'Organize categories', description: 'Keep your catalog structured and easy to browse.' },
  { number: '04', label: 'Your catalog', title: 'Manage product listings', description: 'Create and maintain the listings in your store.' },
  { number: '05', label: 'Order workflow', title: 'Manage customer orders', description: 'Review incoming orders and handle them from one workspace.' },
  { number: '06', label: 'Order visibility', title: 'Track every order', description: 'Keep order progress visible from one place.' },
  { number: '07', label: 'Business network', title: 'Message other businesses', description: 'Build supplier and partner relationships through direct messaging.' },
  { number: '08', label: 'When you need help', title: 'Access business support', description: 'Get platform guidance and support when you need it.' },
];

function FeatureCards() {
  return (
    <DragRail label="Business features">
      {FEATURES.map((feature) => (
        <article
          key={feature.number}
          className="drag-card group flex min-h-[270px] w-[280px] shrink-0 flex-col justify-between rounded-2xl border border-neutral-800 bg-[#101010] p-5 transition duration-300 hover:-translate-y-1 hover:border-neutral-600 hover:bg-[#141414] sm:w-[320px] sm:p-6"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold tracking-[.18em] text-saffron">{feature.number}</span>
            <span className="rounded-full border border-neutral-800 px-2.5 py-1 text-[10px] font-semibold text-neutral-500">{feature.label}</span>
          </div>
          <div className="mt-10">
            <h3 className="max-w-[230px] text-xl font-bold leading-snug transition-colors group-hover:text-saffron">{feature.title}</h3>
            <p className="mt-3 text-sm leading-6 text-neutral-400">{feature.description}</p>
          </div>
          <div className="mt-7 flex items-center justify-between border-t border-neutral-800 pt-4">
            <span className="text-[10px] font-bold uppercase tracking-[.18em] text-neutral-600">Karobar workspace</span>
            <span className="text-lg text-neutral-600 transition-all duration-300 group-hover:translate-x-1 group-hover:text-saffron" aria-hidden="true">→</span>
          </div>
        </article>
      ))}
    </DragRail>
  );
}

function BusinessCard({ business }) {
  return (
    <article className="drag-card group w-[290px] shrink-0 overflow-hidden rounded-2xl border border-neutral-800 bg-[#101010] p-5 transition duration-300 hover:-translate-y-1 hover:border-neutral-600 hover:bg-[#141414] sm:w-[340px]">
      <div className="flex items-start justify-between gap-3">
        <BusinessMark name={business.name} image={business.image} className="h-14 w-14 shrink-0 rounded-xl text-lg transition-transform duration-300 group-hover:scale-105" />
        <span className="rounded-full border border-neutral-800 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
          {business.category || 'Business'}
        </span>
      </div>
      <h3 className="mt-6 truncate text-xl font-bold">{business.name}</h3>
      <p className="mt-2 min-h-[72px] text-sm leading-6 text-neutral-400">
        {business.about || 'Explore this registered business and its independent store.'}
      </p>
      <div className="mt-5 flex items-center justify-between border-t border-neutral-800 pt-4">
        <span className="text-[10px] font-bold uppercase tracking-[.18em] text-neutral-600">Registered business</span>
        <span className="text-sm font-semibold text-saffron transition-transform duration-300 group-hover:translate-x-1">Explore ↗</span>
      </div>
    </article>
  );
}

const STEPS = [
  { number: '01', title: 'Create your profile', text: 'Register your business and set up its identity.' },
  { number: '02', title: 'Build your store', text: 'Organize your listings and manage customer orders.' },
  { number: '03', title: 'Grow connections', text: 'Get discovered and communicate with other businesses.' },
];

function Messenger() {
  const [messages, setMessages] = useState([
    { mine: false, text: 'Hello, do you supply in bulk?' },
    { mine: true, text: 'Yes, send me the details.' },
  ]);
  const [value, setValue] = useState('');
  const [typing, setTyping] = useState(false);
  const messageList = useRef(null);

  useEffect(() => {
    messageList.current?.scrollTo({ top: messageList.current.scrollHeight, behavior: 'smooth' });
  }, [messages, typing]);

  const send = (event) => {
    event.preventDefault();
    if (!value.trim()) return;
    setMessages((current) => [...current, { mine: true, text: value.trim() }]);
    setValue('');
    setTyping(true);
    window.setTimeout(() => {
      setMessages((current) => [...current, { mine: false, text: 'Thanks, I will get back to you shortly.' }]);
      setTyping(false);
    }, 1200);
  };

  return (
    <div className="panel mx-auto w-full max-w-md overflow-hidden">
      <div className="flex items-center justify-between border-b border-neutral-800 px-4 py-4">
        <div>
          <p className="text-sm font-semibold">Business messenger</p>
          <p className="mt-1 text-[10px] text-neutral-600">A look at business-to-business chat</p>
        </div>
        <span className="h-2 w-2 rounded-full bg-emerald-500" />
      </div>
      <div ref={messageList} className="h-56 space-y-3 overflow-y-auto p-4">
        {messages.map((message, index) => (
          <p key={index} className={'fade-in w-fit max-w-[82%] rounded-2xl px-3.5 py-2.5 text-sm ' + (message.mine ? 'ml-auto bg-saffron text-black' : 'bg-neutral-800 text-neutral-200')}>
            {message.text}
          </p>
        ))}
        {typing && <p className="fade-in flex w-fit gap-1 rounded-2xl bg-neutral-800 px-4 py-3" aria-label="Typing">
          {[0, 1, 2].map((item) => <i key={item} className="dot h-1.5 w-1.5 rounded-full bg-neutral-400" style={{ animationDelay: (item * 0.2) + 's' }} />)}
        </p>}
      </div>
      <form onSubmit={send} className="flex gap-2 border-t border-neutral-800 p-3">
        <input className="field !py-2" value={value} onChange={(event) => setValue(event.target.value)} placeholder="Write a message" maxLength={120} aria-label="Message" />
        <button className="btn !py-2" type="submit">Send</button>
      </form>
    </div>
  );
}

const FAQS = [
  ['Who is Karobar designed for?', 'Karobar connects independent businesses with customers and other businesses.'],
  ['What can a business manage?', 'Businesses can register an organization, open a store, organize categories and listings, manage customer orders, and communicate with other owners.'],
  ['Can customers discover businesses independently?', 'Yes. Customers can explore registered organizations and visit their independent stores.'],
  ['Can customers create accounts?', 'Yes. Customers can register independently and access their own customer dashboard.'],
  ['Can businesses communicate with each other?', 'Yes. Karobar includes a dedicated business messaging experience.'],
  ['Where can I get help?', 'Platform support is available through the support experience, including the AI-powered assistant where enabled.'],
];

function Faq() {
  const [open, setOpen] = useState(0);

  return (
    <div className="mx-auto max-w-3xl divide-y divide-neutral-800 rounded-2xl border border-neutral-800">
      {FAQS.map(([question, answer], index) => (
        <div key={question}>
          <button
            type="button"
            className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left text-sm font-semibold transition-colors hover:text-saffron sm:text-base"
            aria-expanded={open === index}
            onClick={() => setOpen(open === index ? -1 : index)}
          >
            {question}
            <span className={'text-lg text-saffron transition-transform duration-300 ' + (open === index ? 'rotate-45' : '')}>+</span>
          </button>
          <div className={'grid transition-all duration-300 ' + (open === index ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}>
            <p className="overflow-hidden px-5 text-sm leading-6 text-neutral-400">
              <span className="block pb-4">{answer}</span>
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}

function SupportPreview() {
  const [selected, setSelected] = useState(null);
  const prompts = [1, 2, 4];

  return (
    <div className="panel mx-auto w-full max-w-md p-5">
      <div className="mb-4 flex items-center justify-between">
        <p className="text-sm font-semibold">Business support</p>
        <span className="text-[10px] font-bold uppercase tracking-wider text-saffron">Preview</span>
      </div>
      <div className="flex flex-wrap gap-2">
        {prompts.map((index) => (
          <button
            key={index}
            type="button"
            onClick={() => setSelected(index)}
            className={'rounded-full border px-3 py-2 text-xs transition-colors ' + (selected === index ? 'border-saffron/50 bg-[#20180d] text-saffron' : 'border-neutral-800 text-neutral-400 hover:border-neutral-600 hover:text-white')}
          >
            {FAQS[index][0]}
          </button>
        ))}
      </div>
      <div className="mt-4 flex min-h-[100px] items-start rounded-xl bg-neutral-950 p-4 text-sm leading-6 text-neutral-300">
        {selected == null ? 'Choose a topic to preview the kind of guidance available.' : FAQS[selected][1]}
      </div>
    </div>
  );
}

export default function Landing({ signedIn }) {
  const businesses = useBusinesses();
  const registerHref = signedIn ? '#dashboard' : '#signup';

  return (
    <div id="top">
      <style>{'.no-scrollbar{scrollbar-width:none}.no-scrollbar::-webkit-scrollbar{display:none}.drag-rail{scroll-snap-type:x mandatory;scroll-behavior:smooth;cursor:grab;touch-action:pan-x}.drag-rail.is-dragging{scroll-behavior:auto;cursor:grabbing;user-select:none}.drag-card{scroll-snap-align:start}@keyframes fade-in{from{opacity:0;transform:translateY(7px)}to{opacity:1;transform:none}}.fade-in{animation:fade-in .3s ease both}.dot{animation:dot 1.2s infinite}@keyframes dot{0%,80%,100%{opacity:.25}40%{opacity:1}}@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}.drag-rail{scroll-behavior:auto}.fade-in,.dot{animation:none!important}*{transition-duration:0.01ms!important}}'}</style>
      <Nav signedIn={signedIn} />

      <main className="mx-auto max-w-6xl px-5 md:px-6">
        <section className="grid items-center gap-12 pb-14 pt-32 md:grid-cols-[1.02fr_.98fr] md:gap-14 md:pb-20 md:pt-40">
          <div>
            <p className="rise mb-5 text-xs font-bold uppercase tracking-[.24em] text-saffron">A better way to do business</p>
            <h1 className="rise max-w-2xl text-balance text-5xl font-extrabold leading-[1.02] tracking-tight md:text-7xl">
              Where businesses meet opportunity.
            </h1>
            <p className="rise mt-6 max-w-lg text-base leading-7 text-neutral-400 md:text-lg">
              Discover independent businesses, explore their stores, and build stronger commercial connections in one place.
            </p>
            <div className="rise mt-8 flex flex-wrap gap-3">
              <a className="btn" href={BUSINESSES_HREF}>Explore businesses <span aria-hidden="true">↗</span></a>
              <a className="btn-secondary" href={registerHref}>Register your business</a>
            </div>
            <div className="mt-12 flex flex-wrap gap-x-7 gap-y-3 border-t border-neutral-900 pt-5 text-xs text-neutral-500">
              <span><strong className="mr-2 text-white">01</strong>Independent stores</span>
              <span><strong className="mr-2 text-white">02</strong>Order management</span>
              <span><strong className="mr-2 text-white">03</strong>Business network</span>
            </div>
          </div>
          <HeroVisual businesses={businesses.items} live={businesses.live} loading={businesses.loading} />
        </section>

        <Section id="businesses">
          <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <Heading
              eyebrow="The business directory"
              title="Meet the businesses."
              text="Explore registered organizations and the independent stores they run."
            />
            <span className="mb-9 rounded-full border border-neutral-800 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
              {businesses.loading ? 'Loading directory' : businesses.live ? (businesses.items.length ? 'Connected to directory' : 'No listings yet') : 'Directory unavailable'}
            </span>
          </div>

          {businesses.loading ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {[0, 1, 2].map((item) => <div key={item} className="h-56 animate-pulse rounded-2xl border border-neutral-900 bg-[#101010]" />)}
            </div>
          ) : businesses.items.length ? (
            <DragRail label="Registered businesses">
              {businesses.items.map((business, index) => (
                <BusinessCard key={business.id || business.name || index} business={business} />
              ))}
            </DragRail>
          ) : (
            <div className="rounded-2xl border border-dashed border-neutral-800 bg-[#101010] px-6 py-10 text-center">
              <p className="text-base font-semibold text-white">
                {businesses.live ? 'No businesses listed yet.' : 'Business directory is currently unavailable.'}
              </p>
              <p className="mt-2 text-sm text-neutral-500">
                {businesses.live ? 'Registered organizations will appear here.' : 'Business listings will appear here when the service is available.'}
              </p>
            </div>
          )}
        </Section>

        <Section id="how">
          <Heading eyebrow="Simple by design" title="A clearer way to get started." text="Move from business registration to a connected storefront in a few steps." center />
          <div className="grid gap-3 md:grid-cols-3">
            {STEPS.map((step) => (
              <article key={step.number} className="group rounded-2xl border border-neutral-800 bg-[#0d0d0d] p-6 transition duration-300 hover:-translate-y-1 hover:border-neutral-600">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold tracking-[.18em] text-saffron">{step.number}</span>
                  <span className="text-2xl text-neutral-700 transition-colors group-hover:text-saffron" aria-hidden="true">↗</span>
                </div>
                <h3 className="mt-9 text-xl font-bold">{step.title}</h3>
                <p className="mt-3 text-sm leading-6 text-neutral-400">{step.text}</p>
              </article>
            ))}
          </div>
        </Section>

        <Section id="owners">
          <Heading
            eyebrow="For business owners"
            title="Business tools, all in one place."
            text="The everyday essentials for running your organization, store, orders, and business relationships."
          />
          <FeatureCards />
        </Section>

        <Section id="messenger">
          <div className="grid items-center gap-10 md:grid-cols-2">
            <div>
              <p className="mb-3 text-xs font-bold uppercase tracking-[.22em] text-saffron">Business network</p>
              <h2 className="text-3xl font-extrabold tracking-tight md:text-5xl">Better connections. Better business.</h2>
              <p className="mt-4 max-w-md text-sm leading-7 text-neutral-400 md:text-base">
                Reach other business owners directly and keep important conversations in one place.
              </p>
            </div>
            <Messenger />
          </div>
        </Section>

        <Section id="support">
          <div className="grid items-center gap-10 md:grid-cols-2">
            <div>
              <p className="mb-3 text-xs font-bold uppercase tracking-[.22em] text-saffron">Help when you need it</p>
              <h2 className="text-3xl font-extrabold tracking-tight md:text-5xl">Support that stays close.</h2>
              <p className="mt-4 max-w-md text-sm leading-7 text-neutral-400 md:text-base">
                Find guidance for common questions and reach the platform support experience when you need a hand.
              </p>
            </div>
            <SupportPreview />
          </div>
        </Section>

        <Section id="faq">
          <Heading eyebrow="Need to know" title="Frequently asked questions." center />
          <Faq />
        </Section>

        <Section id="cta" className="pb-20">
          <div className="rounded-3xl border border-neutral-800 bg-[#101010] px-6 py-14 text-center sm:py-16">
            <p className="mb-3 text-xs font-bold uppercase tracking-[.22em] text-saffron">Make your next move</p>
            <h2 className="mx-auto max-w-2xl text-3xl font-extrabold tracking-tight md:text-5xl">Give your business room to grow.</h2>
            <p className="mx-auto mt-4 max-w-xl text-sm leading-7 text-neutral-400 md:text-base">
              Build your presence, manage your store, and connect with the Karobar business network.
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <a className="btn" href={registerHref}>Get started</a>
              <a className="btn-secondary" href={BUSINESSES_HREF}>Explore businesses</a>
            </div>
          </div>
        </Section>
      </main>

      <footer className="border-t border-neutral-900">
        <div className="mx-auto flex max-w-6xl flex-col gap-5 px-5 py-9 md:flex-row md:items-center md:justify-between md:px-6">
          <a href="#top" className="text-lg font-extrabold">Karobar<span className="text-saffron">.</span></a>
          <nav className="flex flex-wrap gap-x-6 gap-y-3 text-xs text-neutral-500" aria-label="Footer navigation">
            {[['Businesses', BUSINESSES_HREF], ['Business registration', '#signup'], ['FAQs', '#faq'], ['Support', '#support']].map(([label, href]) => (
              <a key={label} href={href} className="transition-colors hover:text-white">{label}</a>
            ))}
          </nav>
          <p className="text-[11px] text-neutral-700">© {new Date().getFullYear()} Karobar</p>
        </div>
      </footer>
    </div>
  );
}
