import { useEffect, useRef, useState } from 'react';
import { api } from './api';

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
      setCurrent(['faq', 'how', 'owners'].find((id) => (
        document.getElementById(id)?.getBoundingClientRect().top < 140
      )) || '');
    };

    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);

  const links = [
    ['Home', '#top'],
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


function PlatformPreview() {
  const items = [
    ['◫', 'Product catalog', 'Keep your listings organized'],
    ['▤', 'Order management', 'Review and process orders'],
    ['⌘', 'Business network', 'Build useful connections'],
  ];
  return (
    <div className="karobar-hero-preview">
      <div className="khp-toolbar">
        <div><p className="khp-kicker">KAROBAR WORKSPACE</p><p className="khp-heading">Business overview</p></div>
        <span className="khp-preview-pill"><i /> Platform preview</span>
      </div>
      <div className="khp-body">
        <aside className="khp-sidebar" aria-label="Workspace preview navigation">
          <div className="khp-mark">K<span>.</span></div>
          {['Overview', 'Products', 'Orders', 'Customers', 'Discover'].map((label, index) => (
            <div key={label} className={'khp-nav-item ' + (index === 0 ? 'is-current' : '')}>
              <i>{['⌂', '▦', '▤', '◎', '⌘'][index]}</i><span>{label}</span>
            </div>
          ))}
        </aside>
        <div className="khp-main">
          <div className="khp-greeting">
            <div><span>YOUR BUSINESS, ORGANIZED</span><h3>Everything in one place.</h3></div>
            <span className="khp-date">WORKSPACE</span>
          </div>
          <div className="khp-modules">
            {items.map(([icon, title, description]) => (
              <div className="khp-module" key={title}>
                <span className="khp-module-icon">{icon}</span>
                <div><b>{title}</b><small>{description}</small></div>
                <span className="khp-arrow">↗</span>
              </div>
            ))}
          </div>
          <div className="khp-activity">
            <div className="khp-activity-head"><b>Daily operations</b><span>CONNECTED WORKFLOW</span></div>
            <div className="khp-activity-line"><i className="done">✓</i><div><b>Products and stock</b><small>Maintain your catalog</small></div><span>01</span></div>
            <div className="khp-activity-line"><i className="done">✓</i><div><b>Customer orders</b><small>Keep every order moving</small></div><span>02</span></div>
            <div className="khp-activity-line"><i>↗</i><div><b>Business connections</b><small>Reach customers and suppliers</small></div><span>03</span></div>
          </div>
        </div>
      </div>
      <div className="khp-footer"><span>One workspace for your business.</span><b>KAROBAR <i>•</i></b></div>
    </div>
  );
}

const FEATURES = [
  { number: '01', tag: 'Overview', title: 'Business dashboard', description: 'See the important parts of your operation from one clear workspace.', visual: 'overview' },
  { number: '02', tag: 'Catalog', title: 'Product management', description: 'Create listings, organize categories and keep product information up to date.', visual: 'catalog' },
  { number: '03', tag: 'Inventory', title: 'Stock visibility', description: 'Monitor availability and keep stock information accurate as products move.', visual: 'inventory' },
  { number: '04', tag: 'Orders', title: 'Order management', description: 'Review incoming orders, update progress and keep customer purchases organized.', visual: 'orders' },
  { number: '05', tag: 'Storefront', title: 'Customer marketplace', description: 'Give customers a simple way to browse your store and place orders.', visual: 'storefront' },
  { number: '06', tag: 'Discover', title: 'Business connections', description: 'Find other businesses, start conversations and explore supplier relationships.', visual: 'discover' },
  { number: '07', tag: 'Messaging', title: 'Live communication', description: 'Keep conversations with customers and business owners in one place.', visual: 'messaging' },
  { number: '08', tag: 'Support', title: 'AI-powered assistance', description: 'Get help with platform workflows and common business questions.', visual: 'support' },
];

function FeatureVisual({ type }) {
  if (type === 'overview') return (
    <div className="kfv">
      <div className="kfv-window"><span>BUSINESS OVERVIEW</span><i>WORKSPACE</i></div>
      <div className="kfv-overview-grid">
        {['PRODUCTS', 'ORDERS', 'CUSTOMERS'].map((label, i) => (
          <div className="kfv-overview-tile" key={label}><small>{label}</small><b>{['Catalog', 'Workflow', 'Storefront'][i]}</b><span>{['Manage listings', 'Track progress', 'Serve buyers'][i]}</span></div>
        ))}
      </div>
      <div className="kfv-chart"><div className="kfv-chart-label"><b>Store activity</b><span>OVERVIEW</span></div><div className="kfv-bars">{[34,52,43,68,49,80,62,92,72,100,76,88].map((height, i) => <i key={i} style={{height:height+'%'}} />)}</div></div>
    </div>
  );
  if (type === 'catalog') return (
    <div className="kfv">
      <div className="kfv-window"><span>PRODUCT CATALOG</span><i>+ ADD PRODUCT</i></div>
      <div className="kfv-product-grid">
        {['Daily essentials','Fresh produce','Home supplies'].map((label,i) => (
          <div className="kfv-product" key={label}><div className={'kfv-product-art art-'+i}><span>{['▧','◈','▦'][i]}</span></div><b>{label}</b><small>{['Category · 08 items','Category · 12 items','Category · 06 items'][i]}</small><div className="kfv-product-line" /></div>
        ))}
      </div>
      <div className="kfv-catalog-foot"><span>PRODUCT INFORMATION</span><b>Organized and easy to update <i>↗</i></b></div>
    </div>
  );
  if (type === 'inventory') return (
    <div className="kfv">
      <div className="kfv-window"><span>STOCK OVERVIEW</span><i>INVENTORY</i></div>
      <div className="kfv-stock-list">
        {[['Everyday item','In stock',84],['Popular item','Low stock',34],['Seasonal item','In stock',68],['New arrival','Updating',52]].map(([name,status,width]) => (
          <div className="kfv-stock-row" key={name}><div><b>{name}</b><span className={status==='Low stock'?'warning':''}>{status}</span></div><i><em style={{width:width+'%'}} /></i></div>
        ))}
      </div>
      <div className="kfv-note"><i>!</i><span>Keep availability current for every listing.</span></div>
    </div>
  );
  if (type === 'orders') return (
    <div className="kfv">
      <div className="kfv-window"><span>ORDER WORKFLOW</span><i>MANAGEMENT</i></div>
      <div className="kfv-order-top"><b>Incoming order</b><span>ORDER DETAILS <i>↗</i></span></div>
      <div className="kfv-order-items"><div className="kfv-order-thumb">▦</div><div><b>Customer purchase</b><small>Items and order information</small></div><strong>RECEIVED</strong></div>
      <div className="kfv-order-flow">{['Received','Processing','Completed'].map((step,i) => <div className={i===0?'active':''} key={step}><i>{i===0?'✓':i+1}</i><span>{step}</span></div>)}</div>
      <div className="kfv-note"><i>✓</i><span>Clear status updates from one place.</span></div>
    </div>
  );
  if (type === 'storefront') return (
    <div className="kfv kfv-store">
      <div className="kfv-store-top"><div className="kfv-store-mark">K<span>.</span></div><div><b>Your Store</b><small>Customer storefront</small></div><span>VIEW STORE ↗</span></div>
      <div className="kfv-store-banner"><span>DISCOVER THE STORE</span><b>Products for everyday needs.</b></div>
      <div className="kfv-store-products">{['Essentials','Fresh picks','More to explore'].map((label,i) => <div key={label}><i className={'store-art store-art-'+i} /><b>{label}</b><small>Browse products →</small></div>)}</div>
    </div>
  );
  if (type === 'discover') return (
    <div className="kfv kfv-network">
      <div className="kfv-window"><span>BUSINESS DISCOVER</span><i>NETWORK</i></div>
      <div className="kfv-network-map">
        <i className="kfv-network-line line-one" /><i className="kfv-network-line line-two" /><i className="kfv-network-line line-three" />
        <div className="kfv-node node-main"><b>K</b><span>Your business</span></div><div className="kfv-node node-one"><b>F</b><span>Supplier</span></div><div className="kfv-node node-two"><b>M</b><span>Retailer</span></div><div className="kfv-node node-three"><b>A</b><span>Partner</span></div>
      </div>
      <div className="kfv-network-foot"><span>Discover businesses</span><b>Connect <i>↗</i></b></div>
    </div>
  );
  if (type === 'messaging') return (
    <div className="kfv kfv-messages">
      <div className="kfv-window"><span>LIVE MESSAGING</span><i>CONVERSATION</i></div>
      <div className="kfv-chat-person"><i>F</i><div><b>Business owner</b><small>Conversation preview</small></div><span>ONLINE</span></div>
      <div className="kfv-chat-bubble">Hello, are these items available in bulk?</div>
      <div className="kfv-chat-bubble mine">Yes, I can share the details with you.</div>
      <div className="kfv-chat-bubble short">Thanks. Looking forward to it.</div>
      <div className="kfv-chat-compose"><span>Write a message…</span><b>↑</b></div>
    </div>
  );
  return (
    <div className="kfv kfv-assistant">
      <div className="kfv-window"><span>SUPPORT ASSISTANT</span><i>READY TO HELP</i></div>
      <div className="kfv-assistant-question"><small>YOUR QUESTION</small><b>How do I update product stock?</b></div>
      <div className="kfv-assistant-answer"><div><i>✦</i><b>Karobar assistant</b></div><p>Open your product catalog, choose the item and update its available quantity.</p><div className="kfv-answer-lines"><i /><i /><i /></div></div>
      <div className="kfv-assistant-foot"><span>Platform guidance</span><b>Ask another question ↗</b></div>
    </div>
  );
}

function FeatureCards() {
  const [active, setActive] = useState(0);
  const pointerStart = useRef(null);
  const current = FEATURES[active];
  const select = (index) => setActive(Math.max(0, Math.min(FEATURES.length-1,index)));
  const onKeyDown = (event) => {
    if (event.key==='ArrowRight') { event.preventDefault(); select(active+1); }
    if (event.key==='ArrowLeft') { event.preventDefault(); select(active-1); }
  };
  const onPointerDown = (event) => {
    pointerStart.current = event.clientX;
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onPointerUp = (event) => {
    if (pointerStart.current==null) return;
    const delta = event.clientX-pointerStart.current;
    pointerStart.current = null;
    if (Math.abs(delta)>42) select(active+(delta<0?1:-1));
  };
  return (
    <div className="karobar-feature-carousel">
      <div className="karobar-feature-heading">
        <div><p className="karobar-section-label">THE KAROBAR PLATFORM</p><h3>One platform. Every moving part.</h3><p>Explore the tools that keep your business connected and organized.</p></div>
        <div className="karobar-feature-controls"><span><b>{current.number}</b><i>/ 08</i></span>
          <button type="button" onClick={()=>select(active-1)} disabled={active===0} aria-label="Previous feature">←</button>
          <button type="button" onClick={()=>select(active+1)} disabled={active===FEATURES.length-1} aria-label="Next feature">→</button>
        </div>
      </div>
      <div className="karobar-feature-stage" role="group" aria-roledescription="carousel" aria-label="Karobar platform features" tabIndex={0} onKeyDown={onKeyDown} onPointerDown={onPointerDown} onPointerUp={onPointerUp} onPointerCancel={()=>{pointerStart.current=null;}}>
        {FEATURES.map((feature,index) => {
          const offset=index-active, distance=Math.abs(offset), scale=distance===0?1:distance===1?.88:.77;
          return (
            <article key={feature.number} className={'karobar-feature-card '+(index===active?'is-active':'')} aria-hidden={index!==active} onClick={()=>{if(index!==active)select(index);}}
              style={{transform:'translate3d(calc(-50% + '+(offset*94)+'%), '+(Math.min(distance,2)*12)+'px, '+(-distance*105)+'px) rotateY('+(-offset*13)+'deg) scale('+scale+')',opacity:distance>2?0:(distance===2?.38:distance===1?.86:1),zIndex:20-distance,pointerEvents:distance>1?'none':'auto'}}>
              <div className="karobar-feature-visual"><FeatureVisual type={feature.visual} /></div>
              <div className="karobar-feature-copy">
                <div className="karobar-feature-meta"><span>{feature.number} / 08</span><b>{feature.tag}</b></div>
                <h4>{feature.title}</h4><p>{feature.description}</p>
                <div className="karobar-feature-foot"><span>BUILT INTO KAROBAR</span><i>↗</i></div>
              </div>
            </article>
          );
        })}
      </div>
      <div className="karobar-feature-tabs" role="tablist" aria-label="Choose a Karobar feature">
        {FEATURES.map((feature,index)=><button key={feature.number} type="button" role="tab" aria-selected={index===active} className={index===active?'is-active':''} onClick={()=>select(index)}><span>{feature.number}</span>{feature.tag}</button>)}
      </div>
    </div>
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
    const registerHref = signedIn ? '#dashboard' : '#signup';

  return (
    <div id="top">
      <style>{\n@keyframes fade-in{from{opacity:0;transform:translateY(7px)}to{opacity:1;transform:none}}\n.fade-in{animation:fade-in .3s ease both}.dot{animation:dot 1.2s infinite}\n@keyframes dot{0%,80%,100%{opacity:.25}40%{opacity:1}}\n.karobar-hero-preview{position:relative;width:100%;max-width:590px;margin:0 auto;overflow:hidden;border:1px solid #34302a;border-radius:24px;background:#0b0b0b;box-shadow:0 34px 90px rgba(0,0,0,.48)}\n.khp-toolbar{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:21px 23px;border-bottom:1px solid #272727}\n.khp-kicker,.khp-greeting>div>span{display:block;color:#9a9a9a;font:700 9px/1.4 ui-monospace,monospace;letter-spacing:.16em}\n.khp-heading{margin-top:5px;color:#fff;font-size:16px;font-weight:800;letter-spacing:-.02em}\n.khp-preview-pill{display:flex;align-items:center;gap:7px;border:1px solid #49371e;border-radius:999px;padding:7px 10px;color:#ffb13b;font-size:9px;font-weight:800;white-space:nowrap}\n.khp-preview-pill i{width:6px;height:6px;border-radius:50%;background:#ff9900;box-shadow:0 0 10px rgba(255,153,0,.55)}\n.khp-body{display:grid;grid-template-columns:126px minmax(0,1fr);min-height:390px}\n.khp-sidebar{padding:17px 11px;border-right:1px solid #242424;background:#090909}\n.khp-mark{display:grid;width:34px;height:34px;place-items:center;margin:0 0 21px 4px;border:1px solid #654417;border-radius:11px;background:#21170a;color:#fff;font-size:18px;font-weight:900}\n.khp-mark span,.khp-store-mark span{color:#ff9900}\n.khp-nav-item{display:flex;align-items:center;gap:9px;margin:4px 0;padding:10px 8px;border-radius:9px;color:#777;font-size:10px}\n.khp-nav-item i{width:16px;color:#8e8e8e;font-size:13px;font-style:normal;text-align:center}\n.khp-nav-item.is-current{background:#21170a;color:#ffb13b}.khp-nav-item.is-current i{color:#ffb13b}\n.khp-main{min-width:0;padding:20px 18px}\n.khp-greeting{display:flex;align-items:flex-end;justify-content:space-between;gap:10px;margin-bottom:17px}\n.khp-greeting h3{margin-top:6px;color:#fff;font-size:17px;font-weight:800;letter-spacing:-.035em}\n.khp-date{color:#777;font:700 8px ui-monospace,monospace;letter-spacing:.12em}\n.khp-modules{display:grid;grid-template-columns:1fr;gap:8px}\n.khp-module{display:flex;align-items:center;gap:11px;min-width:0;border:1px solid #282828;border-radius:12px;background:#101010;padding:11px 12px}\n.khp-module-icon{display:grid;width:34px;height:34px;flex:0 0 34px;place-items:center;border:1px solid #46351d;border-radius:10px;background:#21170a;color:#ffb13b;font-size:17px}\n.khp-module b,.khp-module small{display:block}.khp-module b{color:#e8e8e8;font-size:10px;font-weight:800}.khp-module small{margin-top:3px;color:#777;font-size:9px}\n.khp-arrow{margin-left:auto;color:#d99a3c;font-size:14px}\n.khp-activity{margin-top:13px;border:1px solid #282828;border-radius:12px;padding:13px}\n.khp-activity-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:9px}\n.khp-activity-head b{font-size:10px}.khp-activity-head span{color:#696969;font:700 7px ui-monospace,monospace;letter-spacing:.08em}\n.khp-activity-line{display:flex;align-items:center;gap:9px;padding:8px 0;border-top:1px solid #222}\n.khp-activity-line>i{display:grid;width:20px;height:20px;place-items:center;border:1px solid #4b381e;border-radius:7px;color:#ffb13b;font-size:10px;font-style:normal}\n.khp-activity-line>i.done{background:#21170a}\n.khp-activity-line b,.khp-activity-line small{display:block}.khp-activity-line b{font-size:9px}.khp-activity-line small{margin-top:2px;color:#777;font-size:8px}\n.khp-activity-line>span{margin-left:auto;color:#666;font:9px ui-monospace,monospace}\n.khp-footer{display:flex;align-items:center;justify-content:space-between;gap:12px;border-top:1px solid #252525;padding:13px 20px;color:#777;font-size:9px}\n.khp-footer b{color:#bbb;font-size:9px;letter-spacing:.12em}.khp-footer i{color:#ff9900;font-style:normal}\n.karobar-feature-carousel{position:relative;min-width:0}\n.karobar-feature-heading{display:flex;align-items:flex-end;justify-content:space-between;gap:24px;margin-bottom:20px}\n.karobar-section-label{margin-bottom:10px;color:#ffad32;font-size:10px;font-weight:800;letter-spacing:.2em}\n.karobar-feature-heading h3{color:#fff;font-size:clamp(25px,3.5vw,38px);font-weight:900;letter-spacing:-.045em;line-height:1.1}\n.karobar-feature-heading p:not(.karobar-section-label){margin-top:10px;color:#999;font-size:13px;line-height:1.65}\n.karobar-feature-controls{display:flex;flex:0 0 auto;align-items:center;gap:9px}\n.karobar-feature-controls>span{min-width:52px;margin-right:3px;color:#737373;font:12px ui-monospace,monospace}\n.karobar-feature-controls>span b{color:#fff;font-weight:700}.karobar-feature-controls>span i{font-style:normal}\n.karobar-feature-controls button{display:grid;width:42px;height:42px;place-items:center;border:1px solid #383838;border-radius:50%;background:#101010;color:#fff;font-size:17px;transition:border-color .2s,background .2s,transform .2s}\n.karobar-feature-controls button:hover:not(:disabled){border-color:#ff9900;background:#21170a;color:#ffb13b}\n.karobar-feature-controls button:active:not(:disabled){transform:scale(.94)}.karobar-feature-controls button:disabled{cursor:default;opacity:.3}\n.karobar-feature-stage{position:relative;height:510px;overflow:hidden;perspective:1400px;touch-action:pan-y;outline:none}\n.karobar-feature-stage:focus-visible{outline:2px solid #ffb13b;outline-offset:3px;border-radius:20px}\n.karobar-feature-card{position:absolute;top:7px;left:50%;display:flex;width:min(540px,78%);height:480px;flex-direction:column;overflow:hidden;border:1px solid #35302a;border-radius:23px;background:#0c0c0c;box-shadow:0 30px 80px rgba(0,0,0,.58);transform-style:preserve-3d;transition:transform .62s cubic-bezier(.22,1,.36,1),opacity .45s ease,border-color .45s ease;cursor:pointer}\n.karobar-feature-card.is-active{border-color:#765020;box-shadow:0 35px 95px rgba(0,0,0,.65),0 0 0 1px rgba(255,153,0,.08)}\n.karobar-feature-visual{position:relative;display:flex;flex:0 0 245px;align-items:center;justify-content:center;overflow:hidden;border-bottom:1px solid #292929;background-color:#101010;background-image:radial-gradient(rgba(255,255,255,.055) 1px,transparent 1px);background-size:18px 18px}\n.karobar-feature-visual:before{position:absolute;inset:0;background:radial-gradient(280px 170px at 85% 0,rgba(255,153,0,.17),transparent 72%);content:\"\"}\n.kfv{position:relative;width:100%;height:100%;padding:19px 22px;color:#e8e8e8}\n.kfv-window{display:flex;align-items:center;justify-content:space-between;gap:8px;border-bottom:1px solid #2b2b2b;padding-bottom:12px;color:#777;font:700 8px ui-monospace,monospace;letter-spacing:.1em}\n.kfv-window i{color:#ffb13b;font-style:normal;font-size:7px}\n.kfv-overview-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:13px}\n.kfv-overview-tile{min-width:0;border:1px solid #303030;border-radius:9px;background:#141414;padding:10px}\n.kfv-overview-tile small,.kfv-overview-tile b,.kfv-overview-tile span{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n.kfv-overview-tile small{color:#777;font:7px ui-monospace,monospace;letter-spacing:.06em}\n.kfv-overview-tile b{margin-top:8px;font-size:10px}.kfv-overview-tile span{margin-top:4px;color:#888;font-size:8px}\n.kfv-chart{margin-top:12px;border:1px solid #303030;border-radius:10px;background:#111;padding:10px 12px}\n.kfv-chart-label{display:flex;justify-content:space-between;color:#eee;font-size:9px}.kfv-chart-label span{color:#777;font:7px ui-monospace,monospace}\n.kfv-bars{display:flex;height:68px;align-items:flex-end;gap:7px;margin-top:8px;border-bottom:1px solid #333;background:repeating-linear-gradient(to bottom,transparent 0 21px,#222 22px)}\n.kfv-bars i{flex:1;min-width:4px;border-radius:3px 3px 0 0;background:linear-gradient(180deg,#ffb13b,#9b5c13);transform:scaleY(.08);transform-origin:bottom;animation:kf-grow .7s cubic-bezier(.22,1,.36,1) both}\n.kfv-bars i:nth-child(2n){animation-delay:.06s}.kfv-bars i:nth-child(3n){animation-delay:.12s}@keyframes kf-grow{to{transform:scaleY(1)}}\n.kfv-product-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:15px}\n.kfv-product{min-width:0;border:1px solid #303030;border-radius:10px;background:#141414;padding:8px}\n.kfv-product-art{display:grid;height:88px;place-items:center;border-radius:7px;background:#21170a;color:#d99b43;font-size:27px}\n.kfv-product-art.art-1{background:#171d17;color:#8caa86}.kfv-product-art.art-2{background:#191919;color:#aaa}\n.kfv-product b,.kfv-product small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n.kfv-product b{margin-top:8px;font-size:8px}.kfv-product small{margin-top:4px;color:#777;font-size:7px}\n.kfv-product-line{height:3px;margin-top:9px;border-radius:4px;background:#343434}.kfv-product-line:after{display:block;width:65%;height:100%;border-radius:4px;background:#ff9900;content:\"\"}\n.kfv-catalog-foot{display:flex;flex-direction:column;gap:7px;margin-top:12px;color:#888;font-size:8px}\n.kfv-catalog-foot>span{font:7px ui-monospace,monospace;letter-spacing:.1em}.kfv-catalog-foot b{color:#ddd;font-size:9px}.kfv-catalog-foot i{color:#ffb13b;font-style:normal}\n.kfv-stock-list{display:grid;gap:13px;margin-top:18px}\n.kfv-stock-row>div{display:flex;justify-content:space-between;gap:12px;margin-bottom:7px;font-size:9px}\n.kfv-stock-row b{font-weight:700}.kfv-stock-row span{color:#83c49d;font-size:8px}.kfv-stock-row span.warning{color:#ffb13b}\n.kfv-stock-row>i{display:block;height:6px;overflow:hidden;border-radius:99px;background:#292929}.kfv-stock-row>i em{display:block;height:100%;border-radius:99px;background:#a96d22}\n.kfv-note{display:flex;align-items:center;gap:8px;margin-top:17px;border:1px solid #3b3020;border-radius:9px;background:#19140d;padding:9px;color:#bbb;font-size:8px}\n.kfv-note i{display:grid;width:17px;height:17px;place-items:center;border-radius:50%;background:#3c2a11;color:#ffb13b;font-size:9px;font-style:normal}\n.kfv-order-top{display:flex;justify-content:space-between;margin:17px 0 10px;font-size:10px}.kfv-order-top span{color:#777;font:7px ui-monospace,monospace}.kfv-order-top i{color:#ffb13b;font-style:normal}\n.kfv-order-items{display:flex;align-items:center;gap:10px;border:1px solid #333;border-radius:10px;background:#141414;padding:12px}\n.kfv-order-thumb{display:grid;width:34px;height:34px;place-items:center;border-radius:8px;background:#21170a;color:#ffb13b;font-size:17px}\n.kfv-order-items b,.kfv-order-items small{display:block}.kfv-order-items b{font-size:9px}.kfv-order-items small{margin-top:4px;color:#888;font-size:8px}\n.kfv-order-items strong{margin-left:auto;border:1px solid #49371e;border-radius:99px;padding:5px 7px;color:#ffb13b;font:7px ui-monospace,monospace}\n.kfv-order-flow{display:flex;align-items:flex-start;justify-content:space-between;gap:5px;margin-top:20px}\n.kfv-order-flow>div{position:relative;display:flex;flex:1;flex-direction:column;align-items:center;gap:7px;color:#777;font-size:8px}\n.kfv-order-flow>div:not(:last-child):after{position:absolute;top:11px;left:calc(50% + 16px);width:calc(100% - 22px);border-top:1px dashed #4b3a23;content:\"\"}\n.kfv-order-flow i{display:grid;width:23px;height:23px;place-items:center;border:1px solid #454545;border-radius:50%;font-size:9px;font-style:normal}\n.kfv-order-flow .active i{border-color:#ff9900;background:#291c0b;color:#ffb13b}\n.kfv-store{padding:18px 21px}.kfv-store-top{display:flex;align-items:center;gap:9px}\n.kfv-store-mark{display:grid;width:31px;height:31px;place-items:center;border:1px solid #513b1e;border-radius:9px;background:#21170a;font-size:15px;font-weight:900}\n.kfv-store-top b,.kfv-store-top small{display:block}.kfv-store-top b{font-size:10px}.kfv-store-top small{margin-top:3px;color:#888;font-size:8px}\n.kfv-store-top>span{margin-left:auto;color:#ffb13b;font:7px ui-monospace,monospace}\n.kfv-store-banner{display:flex;height:78px;flex-direction:column;justify-content:center;gap:7px;margin-top:13px;border:1px solid #48341b;border-radius:10px;background:#1d160c;padding:13px}\n.kfv-store-banner span{color:#ffb13b;font:7px ui-monospace,monospace;letter-spacing:.12em}.kfv-store-banner b{font-size:13px}\n.kfv-store-products{display:grid;grid-template-columns:repeat(3,1fr);gap:9px;margin-top:12px}\n.kfv-store-products>div{min-width:0;border:1px solid #303030;border-radius:9px;background:#141414;padding:7px}\n.kfv-store-products b,.kfv-store-products small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n.kfv-store-products b{margin-top:7px;font-size:8px}.kfv-store-products small{margin-top:4px;color:#888;font-size:7px}\n.store-art{display:block;height:55px;border-radius:6px;background:#2b2012}.store-art-1{background:#1c261b}.store-art-2{background:#242424}\n.kfv-network-map{position:relative;height:150px;margin-top:6px}\n.kfv-network-line{position:absolute;top:50%;left:50%;width:34%;border-top:1px dashed #78501f;transform-origin:left}\n.kfv-network-line.line-one{transform:rotate(-150deg)}.kfv-network-line.line-two{transform:rotate(-25deg)}.kfv-network-line.line-three{transform:rotate(150deg)}\n.kfv-node{position:absolute;display:flex;min-width:74px;align-items:center;gap:7px;border:1px solid #3d3426;border-radius:9px;background:#15120d;padding:7px;color:#ddd;font-size:8px}\n.kfv-node b{display:grid;width:22px;height:22px;place-items:center;border-radius:7px;background:#30210e;color:#ffb13b;font-size:9px}\n.node-main{top:58px;left:50%;transform:translateX(-50%);border-color:#78501f}.node-one{top:8px;left:7%}.node-two{top:8px;right:5%}.node-three{right:8%;bottom:0}\n.kfv-network-foot{display:flex;justify-content:space-between;border-top:1px solid #2b2b2b;padding-top:10px;color:#999;font-size:8px}\n.kfv-network-foot b{color:#ffb13b}.kfv-network-foot i{font-style:normal}\n.kfv-chat-person{display:flex;align-items:center;gap:9px;margin-top:12px}\n.kfv-chat-person>i{display:grid;width:29px;height:29px;place-items:center;border-radius:50%;background:#2b2113;color:#ffb13b;font-size:10px;font-style:normal}\n.kfv-chat-person b,.kfv-chat-person small{display:block}.kfv-chat-person b{font-size:9px}.kfv-chat-person small{margin-top:3px;color:#888;font-size:8px}\n.kfv-chat-person>span{margin-left:auto;color:#81b995;font:7px ui-monospace,monospace}\n.kfv-chat-bubble{width:78%;margin-top:12px;border:1px solid #343434;border-radius:12px 12px 12px 3px;background:#191919;padding:9px 11px;color:#ccc;font-size:9px}\n.kfv-chat-bubble.mine{margin-left:auto;border-color:#66461d;border-radius:12px 12px 3px 12px;background:#2a1e0e;color:#f2e2cc}\n.kfv-chat-bubble.short{width:62%;margin-top:8px}\n.kfv-chat-compose{display:flex;justify-content:space-between;margin-top:13px;border:1px solid #343434;border-radius:10px;background:#111;padding:9px 11px;color:#777;font-size:8px}\n.kfv-chat-compose b{display:grid;width:19px;height:19px;place-items:center;border-radius:6px;background:#ff9900;color:#16100a;font-size:12px}\n.kfv-assistant-question{display:flex;flex-direction:column;gap:7px;margin:14px 0 9px;border:1px solid #333;border-radius:10px;background:#151515;padding:11px}\n.kfv-assistant-question small{color:#888;font:7px ui-monospace,monospace;letter-spacing:.1em}.kfv-assistant-question b{font-size:10px}\n.kfv-assistant-answer{border:1px solid #49371e;border-radius:10px;background:#19140d;padding:11px}\n.kfv-assistant-answer>div:first-child{display:flex;align-items:center;gap:7px;color:#ffb13b;font-size:8px}.kfv-assistant-answer>div:first-child i{font-style:normal}\n.kfv-assistant-answer p{margin-top:9px;color:#d2d2d2;font-size:9px;line-height:1.5}\n.kfv-answer-lines{display:grid;gap:5px;margin-top:10px}.kfv-answer-lines i{display:block;height:4px;border-radius:5px;background:#5b4729}.kfv-answer-lines i:nth-child(2){width:82%}.kfv-answer-lines i:nth-child(3){width:56%}\n.kfv-assistant-foot{display:flex;justify-content:space-between;margin-top:11px;color:#888;font-size:8px}.kfv-assistant-foot b{color:#ffb13b;font-size:8px}\n.karobar-feature-copy{display:flex;flex:1;flex-direction:column;padding:19px 23px 17px}\n.karobar-feature-meta{display:flex;align-items:center;justify-content:space-between;color:#777;font:8px ui-monospace,monospace;letter-spacing:.1em;text-transform:uppercase}\n.karobar-feature-meta b{border:1px solid #46351d;border-radius:99px;padding:5px 9px;color:#ffb13b;font-size:8px;font-weight:700}\n.karobar-feature-copy h4{margin-top:15px;color:#fff;font-size:23px;font-weight:900;letter-spacing:-.04em}\n.karobar-feature-copy p{max-width:440px;margin-top:8px;color:#a4a4a4;font-size:12px;line-height:1.65}\n.karobar-feature-foot{display:flex;align-items:center;justify-content:space-between;margin-top:auto;border-top:1px solid #292929;padding-top:12px;color:#666;font:7px ui-monospace,monospace;letter-spacing:.13em}\n.karobar-feature-foot i{color:#ffb13b;font-size:15px;font-style:normal}\n.karobar-feature-tabs{display:flex;gap:4px;max-width:100%;overflow-x:auto;border-bottom:1px solid #292929;scrollbar-width:none}\n.karobar-feature-tabs::-webkit-scrollbar{display:none}\n.karobar-feature-tabs button{position:relative;display:flex;flex:0 0 auto;align-items:center;gap:8px;border:0;background:transparent;padding:13px 15px;color:#777;font-size:10px;font-weight:700;transition:color .2s}\n.karobar-feature-tabs button:after{position:absolute;right:10px;bottom:-1px;left:10px;height:2px;background:#ff9900;content:\"\";transform:scaleX(0);transition:transform .3s}\n.karobar-feature-tabs button.is-active,.karobar-feature-tabs button:hover{color:#fff}\n.karobar-feature-tabs button.is-active:after{transform:scaleX(1)}\n.karobar-feature-tabs button span{color:#666;font:8px ui-monospace,monospace}.karobar-feature-tabs button.is-active span{color:#ffb13b}\n@media(max-width:700px){\n .khp-toolbar{padding:17px}.khp-body{grid-template-columns:67px minmax(0,1fr);min-height:0}.khp-sidebar{padding:13px 7px}.khp-mark{margin-left:9px}.khp-nav-item{justify-content:center;padding:10px 4px}.khp-nav-item span{display:none}.khp-main{padding:15px 11px}.khp-greeting h3{font-size:14px}.khp-date{display:none}.khp-module{gap:8px;padding:9px}.khp-module small{font-size:8px}.khp-activity{padding:10px}.khp-footer{padding:12px 15px}\n .karobar-feature-heading{align-items:flex-start;flex-direction:column}.karobar-feature-controls{align-self:flex-end;margin-top:-4px}.karobar-feature-stage{height:470px}.karobar-feature-card{top:7px;width:88%;height:445px}.karobar-feature-visual{flex-basis:210px}.karobar-feature-copy{padding:16px 18px}.karobar-feature-copy h4{font-size:20px}\n .kfv{padding:15px}.kfv-product-art{height:70px}.kfv-bars{height:54px}.kfv-stock-list{gap:10px}.kfv-network-map{height:132px}.kfv-node{min-width:66px;padding:5px;font-size:7px}.node-main{top:52px}\n}\n@media(max-width:420px){\n .khp-preview-pill{padding:6px 8px;font-size:8px}.khp-footer{font-size:8px}.khp-activity-head span{display:none}\n .karobar-feature-stage{height:450px}.karobar-feature-card{height:425px;width:91%}.karobar-feature-visual{flex-basis:195px}.karobar-feature-copy h4{font-size:18px}.karobar-feature-copy p{font-size:11px}\n .kfv-overview-tile{padding:7px}.kfv-overview-tile small{font-size:6px}.kfv-overview-tile b{font-size:8px}.kfv-overview-tile span{font-size:7px}.kfv-product-grid{gap:6px}.kfv-product{padding:6px}.kfv-product-art{height:60px}.kfv-store-products{gap:6px}\n}\n@media(prefers-reduced-motion:reduce){\n .karobar-feature-card,.karobar-feature-tabs button,.karobar-feature-tabs button:after,.karobar-feature-controls button{transition:none!important}\n .kfv-bars i{animation:none!important;transform:none}\n .fade-in,.dot{animation:none!important}\n}\n}</style>
      <Nav signedIn={signedIn} />

      <main className="mx-auto max-w-6xl px-5 md:px-6">
        <section className="grid items-center gap-12 pb-14 pt-32 md:grid-cols-[1.02fr_.98fr] md:gap-14 md:pb-20 md:pt-40">
          <div>
            <p className="rise mb-5 text-xs font-bold uppercase tracking-[.24em] text-saffron">A better way to do business</p>
            <h1 className="rise max-w-2xl text-balance text-5xl font-extrabold leading-[1.02] tracking-tight md:text-7xl">
              Run your business. All in one place.
            </h1>
            <p className="rise mt-6 max-w-lg text-base leading-7 text-neutral-400 md:text-lg">
              Manage your products, track customer orders, connect with suppliers and keep daily operations moving from one workspace.
            </p>
            <div className="rise mt-8 flex flex-wrap gap-3">
              <a className="btn" href="#owners">Explore the platform <span aria-hidden="true">↗</span></a>
              <a className="btn-secondary" href={registerHref}>Register your business</a>
            </div>
            <div className="mt-12 flex flex-wrap gap-x-7 gap-y-3 border-t border-neutral-900 pt-5 text-xs text-neutral-500">
              <span><strong className="mr-2 text-white">01</strong>Independent stores</span>
              <span><strong className="mr-2 text-white">02</strong>Order management</span>
              <span><strong className="mr-2 text-white">03</strong>Business network</span>
            </div>
          </div>
          <PlatformPreview />
        </section>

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
              <a className="btn-secondary" href="#owners">Explore businesses</a>
            </div>
          </div>
        </Section>
      </main>

      <footer className="border-t border-neutral-900">
        <div className="mx-auto flex max-w-6xl flex-col gap-5 px-5 py-9 md:flex-row md:items-center md:justify-between md:px-6">
          <a href="#top" className="text-lg font-extrabold">Karobar<span className="text-saffron">.</span></a>
          <nav className="flex flex-wrap gap-x-6 gap-y-3 text-xs text-neutral-500" aria-label="Footer navigation">
            {[['Platform features', '#owners'], ['Business registration', '#signup'], ['FAQs', '#faq'], ['Support', '#support']].map(([label, href]) => (
              <a key={label} href={href} className="transition-colors hover:text-white">{label}</a>
            ))}
          </nav>
          <p className="text-[11px] text-neutral-700">© {new Date().getFullYear()} Karobar</p>
        </div>
      </footer>
    </div>
  );
}
