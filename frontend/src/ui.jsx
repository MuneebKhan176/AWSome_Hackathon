import { useId, useMemo } from 'react';

/** Tiny area sparkline from a numeric series. */
export function Sparkline({ values = [], color = '#ff9900', height = 36 }) {
  const gid = useId().replace(/:/g, '');
  const { line, area } = useMemo(() => {
    const nums = values.map((v) => Number(v) || 0);
    if (nums.length < 2) return { line: '', area: '' };
    const W = 120;
    const max = Math.max(...nums, 1);
    const min = Math.min(...nums, 0);
    const span = max - min || 1;
    const pts = nums.map((v, i) => [
      (i / (nums.length - 1)) * W,
      height - 3 - ((v - min) / span) * (height - 8),
    ]);
    const l = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
    return { line: l, area: `${l} L${W},${height} L0,${height} Z` };
  }, [values, height]);

  if (!line) return <div style={{ height }} />;
  return (
    <svg viewBox={`0 0 120 ${height}`} preserveAspectRatio="none" className="w-full" style={{ height }} aria-hidden="true">
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.35" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${gid})`} />
      <path d={line} fill="none" stroke={color} strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Change pill. `invert` flips good/bad (e.g. spending going up is bad). */
export function Delta({ pct, invert = false }) {
  if (pct === null || pct === undefined) return <span className="text-[11px] text-neutral-600">—</span>;
  const n = Number(pct);
  if (!Number.isFinite(n)) return null;
  const up = n > 0;
  const flat = n === 0;
  const good = flat ? null : invert ? !up : up;
  const tone = flat
    ? 'bg-neutral-900 text-neutral-400'
    : good
      ? 'bg-emerald-950/60 text-emerald-300'
      : 'bg-red-950/60 text-red-300';
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold ${tone}`}>
      {flat ? '•' : up ? '▲' : '▼'} {Math.abs(n)}%
    </span>
  );
}

/** Segmented control. options: [{ id, label }] */
export function Seg({ options, value, onChange, className = '' }) {
  return (
    <div className={`seg ${className}`} role="tablist">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="tab"
          aria-selected={value === o.id}
          onClick={() => onChange(o.id)}
          className={`seg-btn ${value === o.id ? 'active' : ''}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** KPI card with optional sparkline + delta. */
export function StatCard({ label, value, sub = null, pct, invert = false, spark = null, color = '#ff9900', icon = null, badge = null, onClick = null, hero = false }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick || undefined}
      className={`stat-card ${hero ? 'stat-hero' : ''} ${onClick ? 'stat-click' : ''}`}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">{label}</span>
        {badge ? (
          <span className="rounded-full border border-amber-900/70 bg-[#251a0b] px-2 py-0.5 text-[10px] font-bold text-saffron">{badge}</span>
        ) : icon ? (
          <span className="text-base" style={{ color }}>{icon}</span>
        ) : null}
      </div>
      <p className={`mt-2 text-[clamp(1.35rem,2vw,1.8rem)] font-extrabold tracking-tight tabular-nums ${hero ? 'text-saffron' : 'text-white'}`}>{value}</p>
      <div className="mt-2 flex min-h-[24px] flex-wrap items-center gap-2">
        {pct !== undefined && <Delta pct={pct} invert={invert} />}
        {sub && <span className="truncate text-[11px] text-neutral-500">{sub}</span>}
      </div>
      {spark && <div className="mt-2 -mb-1"><Sparkline values={spark} color={color} /></div>}
    </Tag>
  );
}

/** Card with a compact title row. */
export function Card({ title, hint = null, action = null, children, className = '', pad = true }) {
  return (
    <section className={`panel dashboard-panel ${pad ? 'p-5 sm:p-6 lg:p-7' : 'overflow-hidden'} ${className}`}>
      {(title || action) && (
        <div className={`flex flex-wrap items-center justify-between gap-2 ${pad ? 'mb-5' : 'border-b border-neutral-800 px-6 py-5'}`}>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-white">{title}</h2>
            {hint && <p className="mt-0.5 text-[11px] text-neutral-500">{hint}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function LinkBtn({ children, onClick }) {
  return (
    <button type="button" onClick={onClick} className="text-xs font-semibold text-saffron hover:underline">
      {children}
    </button>
  );
}

export function Empty({ children }) {
  return <div className="py-10 text-center text-sm text-neutral-500">{children}</div>;
}

export function Spinner({ label = 'Loading…' }) {
  return (
    <div className="flex items-center justify-center gap-3 py-16 text-sm text-neutral-500">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-neutral-700 border-t-saffron" />
      {label}
    </div>
  );
}
