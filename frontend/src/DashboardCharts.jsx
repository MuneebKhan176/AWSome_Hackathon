import { useMemo, useState } from 'react';
import { formatLabel, formatMoney } from './txUtils';

const DOUGHNUT_COLORS = [
  '#ff9900',
  '#38bdf8',
  '#34d399',
  '#a78bfa',
  '#fb7185',
  '#fbbf24',
  '#2dd4bf',
  '#f472b6',
  '#94a3b8',
];

function shortDate(ymd) {
  return ymd ? ymd.slice(5) : '';
}

function compactAxis(val) {
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`;
  if (val >= 1_000) return `${(val / 1_000).toFixed(1)}k`;
  return String(Math.round(val));
}

function pickTickIndices(len) {
  if (len <= 1) return [0];
  if (len <= 7) return Array.from({ length: len }, (_, i) => i);
  const step = Math.ceil(len / 6);
  const idxs = [];
  for (let i = 0; i < len; i += step) idxs.push(i);
  if (idxs[idxs.length - 1] !== len - 1) idxs.push(len - 1);
  return idxs;
}

export function LineSeriesChart({
  data = [],
  valueKey = 'amount',
  countKey = 'count',
  currency = 'PKR',
  stroke = '#ff9900',
  label = 'Amount',
  onSelectDay,
}) {
  const [hoverIdx, setHoverIdx] = useState(null);
  const W = 680;
  const H = 240;
  const pad = { top: 18, right: 16, bottom: 32, left: 54 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const { maxVal, points, linePath, areaPath, tickIdxs } = useMemo(() => {
    const vals = data.map((d) => Number(d[valueKey] || 0));
    const maxV = Math.max(...vals, 1);
    const n = data.length || 1;
    const pts = data.map((d, i) => {
      const x = pad.left + (n === 1 ? plotW / 2 : (i / (n - 1)) * plotW);
      const v = Number(d[valueKey] || 0);
      const y = pad.top + plotH - (v / maxV) * plotH;
      return { x, y, v, raw: d, i };
    });
    const lp = pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const ap = pts.length
      ? `${lp} L${pts[pts.length - 1].x.toFixed(1)},${(pad.top + plotH).toFixed(1)} L${pts[0].x.toFixed(1)},${(pad.top + plotH).toFixed(1)} Z`
      : '';
    return { maxVal: maxV, points: pts, linePath: lp, areaPath: ap, tickIdxs: pickTickIndices(data.length) };
  }, [data, valueKey, plotW, plotH, pad.left, pad.top]);

  const hovered = hoverIdx != null ? points[hoverIdx] : null;
  const gradId = `grad-${valueKey}`;

  if (!data.length) return <div className="py-12 text-center text-sm text-neutral-500">No data in range.</div>;

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="dashboard-chart h-60 w-full overflow-visible select-none">
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={stroke} stopOpacity="0.28" />
            <stop offset="100%" stopColor={stroke} stopOpacity="0.01" />
          </linearGradient>
        </defs>
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const y = pad.top + plotH * (1 - t);
          return (
            <g key={t}>
              <line x1={pad.left} x2={W - pad.right} y1={y} y2={y} stroke="#222" strokeDasharray={t === 0 ? undefined : '3 3'} />
              <text x={pad.left - 8} y={y + 4} textAnchor="end" className="fill-neutral-500 text-[10px]">
                {compactAxis(maxVal * t)}
              </text>
            </g>
          );
        })}
        {areaPath && <path d={areaPath} className="chart-area-enter" fill={`url(#${gradId})`} />}
        {linePath && <path d={linePath} className="chart-line-draw" fill="none" stroke={stroke} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />}
        {hovered && (
          <line x1={hovered.x} x2={hovered.x} y1={pad.top} y2={pad.top + plotH} stroke="#444" strokeDasharray="3 3" />
        )}
        {points.map((p) => {
          const isHover = hoverIdx === p.i;
          const colW = Math.max(12, plotW / Math.max(points.length, 1));
          return (
            <g key={p.raw.date}>
              {(isHover || p.v > 0 && points.length <= 31) && (
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={isHover ? 5.5 : 3}
                  fill={isHover ? '#fff' : stroke}
                  stroke={stroke}
                  strokeWidth="2"
                />
              )}
              <rect
                x={p.x - colW / 2}
                y={pad.top}
                width={colW}
                height={plotH}
                fill="transparent"
                className="cursor-pointer"
                onMouseEnter={() => setHoverIdx(p.i)}
                onMouseLeave={() => setHoverIdx(null)}
                onClick={() => onSelectDay?.(p.raw.date)}
              />
            </g>
          );
        })}
        {tickIdxs.map((idx) => {
          const p = points[idx];
          if (!p) return null;
          return (
            <text key={idx} x={p.x} y={H - 8} textAnchor="middle" className="fill-neutral-500 text-[10px]">
              {shortDate(p.raw.date)}
            </text>
          );
        })}
      </svg>

      {hovered && (
        <div className="pointer-events-none mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-neutral-800 bg-neutral-950 px-3.5 py-2 text-xs">
          <span className="font-bold text-white">{hovered.raw.date}</span>
          <span className="text-neutral-300">
            {label}: <strong className="text-saffron">{formatMoney(hovered.raw[valueKey], currency)}</strong>
            {countKey && hovered.raw[countKey] !== undefined ? ` · ${hovered.raw[countKey]} record(s)` : ''}
          </span>
          {onSelectDay && <span className="text-[11px] text-neutral-500">Click point to view transactions →</span>}
        </div>
      )}
    </div>
  );
}

export function BarSeriesChart({
  data = [],
  countKey = 'order_count',
  valueKey = 'order_value',
  currency = 'PKR',
  onSelectDay,
}) {
  const [hoverIdx, setHoverIdx] = useState(null);
  const W = 680;
  const H = 240;
  const pad = { top: 18, right: 16, bottom: 32, left: 42 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const { maxCount, bars, tickIdxs } = useMemo(() => {
    const counts = data.map((d) => Number(d[countKey] || 0));
    const maxC = Math.max(...counts, 1);
    const n = data.length || 1;
    const slotW = plotW / n;
    const barW = Math.max(3, Math.min(26, slotW * 0.62));
    const list = data.map((d, i) => {
      const c = Number(d[countKey] || 0);
      const h = (c / maxC) * plotH;
      const x = pad.left + i * slotW + (slotW - barW) / 2;
      const y = pad.top + plotH - h;
      return { x, y, w: barW, h, c, slotX: pad.left + i * slotW, slotW, raw: d, i };
    });
    return { maxCount: maxC, bars: list, tickIdxs: pickTickIndices(data.length) };
  }, [data, countKey, plotW, plotH, pad.left, pad.top]);

  const hovered = hoverIdx != null ? bars[hoverIdx] : null;
  if (!data.length) return <div className="py-12 text-center text-sm text-neutral-500">No data in range.</div>;

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="dashboard-chart h-60 w-full overflow-visible select-none">
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const y = pad.top + plotH * (1 - t);
          return (
            <g key={t}>
              <line x1={pad.left} x2={W - pad.right} y1={y} y2={y} stroke="#222" strokeDasharray={t === 0 ? undefined : '3 3'} />
              <text x={pad.left - 8} y={y + 4} textAnchor="end" className="fill-neutral-500 text-[10px]">
                {Math.round(maxCount * t)}
              </text>
            </g>
          );
        })}
        {bars.map((b) => {
          const active = hoverIdx === b.i;
          return (
            <g key={b.raw.date}>
              <rect
                x={b.x}
                y={b.h > 0 ? b.y : pad.top + plotH - 2}
                width={b.w}
                height={b.h > 0 ? b.h : 2}
                rx={Math.min(4, b.w / 2)}
                className="chart-bar-enter"
                fill={b.c > 0 ? (active ? '#ffb84d' : '#ff9900') : '#222'}
              />
              <rect
                x={b.slotX}
                y={pad.top}
                width={b.slotW}
                height={plotH}
                fill="transparent"
                className="cursor-pointer"
                onMouseEnter={() => setHoverIdx(b.i)}
                onMouseLeave={() => setHoverIdx(null)}
                onClick={() => onSelectDay?.(b.raw.date)}
              />
            </g>
          );
        })}
        {tickIdxs.map((idx) => {
          const b = bars[idx];
          if (!b) return null;
          return (
            <text key={idx} x={b.x + b.w / 2} y={H - 8} textAnchor="middle" className="fill-neutral-500 text-[10px]">
              {shortDate(b.raw.date)}
            </text>
          );
        })}
      </svg>

      {hovered && (
        <div className="pointer-events-none mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-neutral-800 bg-neutral-950 px-3.5 py-2 text-xs">
          <span className="font-bold text-white">{hovered.raw.date}</span>
          <span className="text-neutral-300">
            <strong className="text-saffron">{hovered.c}</strong> order(s) · Value:{' '}
            <strong className="text-white">{formatMoney(hovered.raw[valueKey], currency)}</strong>
          </span>
          {onSelectDay && <span className="text-[11px] text-neutral-500">Click bar to view orders →</span>}
        </div>
      )}
    </div>
  );
}

export function DoughnutChart({ items = [], total = '0.0000', currency = 'PKR', onSelectCategory }) {
  const [hoverIdx, setHoverIdx] = useState(null);
  const size = 210;
  const cx = size / 2;
  const cy = size / 2;
  const r = 74;
  const strokeW = 28;
  const circumference = 2 * Math.PI * r;

  const slices = useMemo(() => {
    const sum = items.reduce((acc, it) => acc + Number(it.amount || 0), 0);
    if (sum <= 0) return [];
    let offset = 0;
    return items.map((it, idx) => {
      const val = Number(it.amount || 0);
      const frac = val / sum;
      const len = frac * circumference;
      const slice = {
        ...it,
        idx,
        color: DOUGHNUT_COLORS[idx % DOUGHNUT_COLORS.length],
        len,
        offset,
      };
      offset += len;
      return slice;
    });
  }, [items, circumference]);

  const hovered = hoverIdx != null ? slices[hoverIdx] : null;

  if (!slices.length) {
    return <div className="py-12 text-center text-sm text-neutral-500">No recorded expenses in this range.</div>;
  }

  return (
    <div className="grid items-center gap-6 sm:grid-cols-[220px_1fr]">
      <div className="relative mx-auto flex h-[210px] w-[210px] items-center justify-center">
        <svg viewBox={`0 0 ${size} ${size}`} className="h-full w-full -rotate-90">
          <circle cx={cx} cy={cy} r={r} fill="none" stroke="#1b1b1b" strokeWidth={strokeW} />
          {slices.map((s) => (
            <circle
              key={s.category}
              cx={cx}
              cy={cy}
              r={r}
              fill="none"
              stroke={s.color}
              strokeWidth={hoverIdx === s.idx ? strokeW + 5 : strokeW}
              strokeDasharray={`${s.len} ${circumference}`}
              strokeDashoffset={-s.offset}
              className="chart-donut-segment cursor-pointer transition-all duration-200"
              onMouseEnter={() => setHoverIdx(s.idx)}
              onMouseLeave={() => setHoverIdx(null)}
              onClick={() => onSelectCategory?.(s.category)}
            />
          ))}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
          <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">
            {hovered ? formatLabel(hovered.category) : 'Total spend'}
          </span>
          <span className="mt-1 text-sm font-extrabold text-white">
            {formatMoney(hovered ? hovered.amount : total, currency)}
          </span>
          {hovered && <span className="mt-0.5 text-[11px] text-saffron">{hovered.share_pct}%</span>}
        </div>
      </div>

      <div className="space-y-2">
        {slices.map((s) => (
          <button
            key={s.category}
            type="button"
            onMouseEnter={() => setHoverIdx(s.idx)}
            onMouseLeave={() => setHoverIdx(null)}
            onClick={() => onSelectCategory?.(s.category)}
            className={`flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left text-xs transition ${
              hoverIdx === s.idx
                ? 'border-saffron/60 bg-neutral-900'
                : 'border-neutral-800 bg-neutral-950 hover:border-neutral-700'
            }`}
          >
            <span className="flex items-center gap-2 font-semibold text-neutral-200">
              <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: s.color }} />
              {formatLabel(s.category)}
              <span className="text-neutral-500">({s.count})</span>
            </span>
            <span className="text-right">
              <span className="font-bold text-white">{formatMoney(s.amount, currency)}</span>
              <span className="ml-2 text-neutral-500">{s.share_pct}%</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function MultiLineAreaChart({ data = [], currency = 'PKR', onSelectDay }) {
  const [hoverIdx, setHoverIdx] = useState(null);
  const [visible, setVisible] = useState({ revenue: true, cost_total: true, expenses: true });
  const W = 760;
  const H = 260;
  const pad = { top: 18, right: 16, bottom: 32, left: 54 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const seriesMeta = [
    { key: 'revenue', label: 'Sales revenue', color: '#ff9900' },
    { key: 'cost_total', label: 'Captured item cost', color: '#60a5fa' },
    { key: 'expenses', label: 'Recorded expenses', color: '#f87171' },
  ];

  const { maxVal, paths, pointsByDay, tickIdxs } = useMemo(() => {
    const activeKeys = seriesMeta.filter((s) => visible[s.key]).map((s) => s.key);
    let maxV = 1;
    for (const d of data) {
      for (const k of activeKeys) {
        const v = Number(d[k] || 0);
        if (v > maxV) maxV = v;
      }
    }
    const n = data.length || 1;
    const xAt = (i) => pad.left + (n === 1 ? plotW / 2 : (i / (n - 1)) * plotW);
    const yAt = (v) => pad.top + plotH - (v / maxV) * plotH;

    const pMap = {};
    for (const s of seriesMeta) {
      if (!visible[s.key] || !data.length) continue;
      const pts = data.map((d, i) => ({ x: xAt(i), y: yAt(Number(d[s.key] || 0)) }));
      const lp = pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
      const ap = `${lp} L${pts[pts.length - 1].x.toFixed(1)},${(pad.top + plotH).toFixed(1)} L${pts[0].x.toFixed(1)},${(pad.top + plotH).toFixed(1)} Z`;
      pMap[s.key] = { lp, ap, pts };
    }
    const dayPts = data.map((d, i) => ({ x: xAt(i), raw: d, i }));
    return { maxVal: maxV, paths: pMap, pointsByDay: dayPts, tickIdxs: pickTickIndices(data.length) };
  }, [data, visible, plotW, plotH, pad.left, pad.top]);

  const hovered = hoverIdx != null ? pointsByDay[hoverIdx] : null;
  if (!data.length) return <div className="py-12 text-center text-sm text-neutral-500">No data in range.</div>;

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-2">
        {seriesMeta.map((s) => (
          <button
            key={s.key}
            type="button"
            onClick={() => setVisible((prev) => ({ ...prev, [s.key]: !prev[s.key] }))}
            className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold transition ${
              visible[s.key] ? 'border-neutral-700 bg-neutral-950 text-white' : 'border-neutral-900 bg-black text-neutral-600'
            }`}
          >
            <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: visible[s.key] ? s.color : '#333' }} />
            {s.label}
          </button>
        ))}
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} className="dashboard-chart h-64 w-full overflow-visible select-none">
        <defs>
          {seriesMeta.map((s) => (
            <linearGradient key={s.key} id={`ear-${s.key}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={s.color} stopOpacity="0.18" />
              <stop offset="100%" stopColor={s.color} stopOpacity="0.01" />
            </linearGradient>
          ))}
        </defs>
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const y = pad.top + plotH * (1 - t);
          return (
            <g key={t}>
              <line x1={pad.left} x2={W - pad.right} y1={y} y2={y} stroke="#222" strokeDasharray={t === 0 ? undefined : '3 3'} />
              <text x={pad.left - 8} y={y + 4} textAnchor="end" className="fill-neutral-500 text-[10px]">
                {compactAxis(maxVal * t)}
              </text>
            </g>
          );
        })}

        {seriesMeta.map((s) => paths[s.key] && (
          <g key={s.key}>
            <path d={paths[s.key].ap} className="chart-area-enter" fill={`url(#ear-${s.key})`} />
            <path d={paths[s.key].lp} className="chart-line-draw" fill="none" stroke={s.color} strokeWidth="2.2" strokeLinejoin="round" />
          </g>
        ))}

        {hovered && (
          <line x1={hovered.x} x2={hovered.x} y1={pad.top} y2={pad.top + plotH} stroke="#555" strokeDasharray="3 3" />
        )}

        {pointsByDay.map((d) => {
          const colW = Math.max(12, plotW / Math.max(pointsByDay.length, 1));
          return (
            <g key={d.raw.date}>
              {hoverIdx === d.i && seriesMeta.map((s) => paths[s.key] && (
                <circle
                  key={s.key}
                  cx={paths[s.key].pts[d.i].x}
                  cy={paths[s.key].pts[d.i].y}
                  r="4.5"
                  fill="#fff"
                  stroke={s.color}
                  strokeWidth="2"
                />
              ))}
              <rect
                x={d.x - colW / 2}
                y={pad.top}
                width={colW}
                height={plotH}
                fill="transparent"
                className="cursor-pointer"
                onMouseEnter={() => setHoverIdx(d.i)}
                onMouseLeave={() => setHoverIdx(null)}
                onClick={() => onSelectDay?.(d.raw.date)}
              />
            </g>
          );
        })}

        {tickIdxs.map((idx) => {
          const p = pointsByDay[idx];
          if (!p) return null;
          return (
            <text key={idx} x={p.x} y={H - 8} textAnchor="middle" className="fill-neutral-500 text-[10px]">
              {shortDate(p.raw.date)}
            </text>
          );
        })}
      </svg>

      {hovered && (
        <div className="mt-2 grid gap-2 rounded-xl border border-neutral-800 bg-neutral-950 p-3 text-xs sm:grid-cols-5">
          <div>
            <p className="font-bold text-white">{hovered.raw.date}</p>
            {hovered.raw.has_incomplete_cost && <p className="text-[11px] text-amber-400">Incomplete cost</p>}
          </div>
          <div><span className="text-neutral-500">Revenue: </span><strong className="text-saffron">{formatMoney(hovered.raw.revenue, currency)}</strong></div>
          <div><span className="text-neutral-500">Cost: </span><strong className="text-sky-400">{formatMoney(hovered.raw.cost_total, currency)}</strong></div>
          <div><span className="text-neutral-500">Expenses: </span><strong className="text-rose-400">{formatMoney(hovered.raw.expenses, currency)}</strong></div>
          <div><span className="text-neutral-500">Est. operating: </span><strong className="text-white">{formatMoney(hovered.raw.estimated_operating_earnings, currency)}</strong></div>
        </div>
      )}
    </div>
  );
}

export function WalletReceiptsBarChart({ wallets = [], currency = 'PKR', onSelectWallet }) {
  const [hoverIdx, setHoverIdx] = useState(null);
  const W = 760;
  const H = 250;
  const pad = { top: 20, right: 16, bottom: 44, left: 56 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const maxVal = useMemo(() => {
    let m = 1;
    for (const w of wallets) {
      const rec = Number(w.received_amount || 0);
      const pend = Number(w.pending_amount || 0);
      if (rec > m) m = rec;
      if (pend > m) m = pend;
    }
    return m;
  }, [wallets]);

  if (!wallets.length) {
    return (
      <div className="py-12 text-center text-sm text-neutral-500">
        No store wallet or bank accounts configured yet. Add one under Workspace → Wallets &amp; Accounts.
      </div>
    );
  }

  const slotW = plotW / wallets.length;
  const barW = Math.min(26, Math.max(10, slotW * 0.28));
  const hovered = hoverIdx != null ? wallets[hoverIdx] : null;

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-4 text-xs text-neutral-400">
        <span className="inline-flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-sm bg-emerald-400" /> Verified received
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-sm bg-[#ff9900]" /> Pending approval
        </span>
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} className="dashboard-chart h-64 w-full overflow-visible select-none">
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const y = pad.top + plotH * (1 - t);
          return (
            <g key={t}>
              <line x1={pad.left} x2={W - pad.right} y1={y} y2={y} stroke="#222" strokeDasharray={t === 0 ? undefined : '3 3'} />
              <text x={pad.left - 8} y={y + 4} textAnchor="end" className="fill-neutral-500 text-[10px]">
                {compactAxis(maxVal * t)}
              </text>
            </g>
          );
        })}

        {wallets.map((w, idx) => {
          const cx = pad.left + slotW * (idx + 0.5);
          const recVal = Number(w.received_amount || 0);
          const pendVal = Number(w.pending_amount || 0);
          const recH = (recVal / maxVal) * plotH;
          const pendH = (pendVal / maxVal) * plotH;
          const isHover = hoverIdx === idx;
          const shortLbl = w.label.length > 14 ? `${w.label.slice(0, 13)}…` : w.label;
          return (
            <g
              key={w.payment_account_id}
              className="cursor-pointer"
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
              onClick={() => onSelectWallet?.(w)}
            >
              <rect
                x={cx - slotW / 2 + 2}
                y={pad.top}
                width={Math.max(4, slotW - 4)}
                height={plotH}
                rx="6"
                fill={isHover ? '#ffffff08' : 'transparent'}
              />
              <rect
                x={cx - barW - 2}
                y={pad.top + plotH - recH}
                width={barW}
                height={Math.max(recVal > 0 ? 3 : 0, recH)}
                rx="4"
                className="chart-bar-enter"
                fill="#34d399"
                opacity={isHover ? 1 : 0.88}
              />
              <rect
                x={cx + 2}
                y={pad.top + plotH - pendH}
                width={barW}
                height={Math.max(pendVal > 0 ? 3 : 0, pendH)}
                rx="4"
                className="chart-bar-enter"
                fill="#ff9900"
                opacity={isHover ? 1 : 0.82}
              />
              <text x={cx} y={H - 22} textAnchor="middle" className="fill-neutral-300 text-[10px] font-semibold">
                {shortLbl}
              </text>
              <text x={cx} y={H - 8} textAnchor="middle" className="fill-neutral-500 text-[9px]">
                {formatLabel(w.provider)}
              </text>
            </g>
          );
        })}
      </svg>

      {hovered && (
        <div className="mt-2 grid gap-2 rounded-xl border border-neutral-800 bg-neutral-950 p-3 text-xs sm:grid-cols-4">
          <div>
            <p className="font-bold text-white">{hovered.label}</p>
            <p className="text-[11px] text-neutral-500">{hovered.account_number || formatLabel(hovered.provider)}</p>
          </div>
          <div>
            <span className="text-neutral-500">Verified: </span>
            <strong className="text-emerald-300">{formatMoney(hovered.received_amount, currency)}</strong>
            <span className="ml-1 text-neutral-500">({hovered.received_count})</span>
          </div>
          <div>
            <span className="text-neutral-500">Pending approval: </span>
            <strong className="text-saffron">{formatMoney(hovered.pending_amount, currency)}</strong>
            <span className="ml-1 text-neutral-500">({hovered.pending_count})</span>
          </div>
          <div>
            <span className="text-neutral-500">Verified share: </span>
            <strong className="text-white">{hovered.share_pct}%</strong>
          </div>
        </div>
      )}
    </div>
  );
}

export function WalletDistributionChart({ wallets = [], totalReceived = '0.0000', currency = 'PKR', onSelectWallet }) {
  const [hoverIdx, setHoverIdx] = useState(null);
  const size = 210;
  const cx = size / 2;
  const cy = size / 2;
  const r = 74;
  const strokeW = 28;
  const circumference = 2 * Math.PI * r;

  const slices = useMemo(() => {
    const sum = wallets.reduce((acc, it) => acc + Number(it.received_amount || 0), 0);
    if (sum <= 0) return [];
    let offset = 0;
    return wallets
      .filter((it) => Number(it.received_amount || 0) > 0)
      .map((it, idx) => {
        const val = Number(it.received_amount || 0);
        const len = (val / sum) * circumference;
        const slice = {
          ...it,
          idx,
          color: DOUGHNUT_COLORS[idx % DOUGHNUT_COLORS.length],
          len,
          offset,
        };
        offset += len;
        return slice;
      });
  }, [wallets, circumference]);

  const hovered = hoverIdx != null ? slices[hoverIdx] : null;

  if (!slices.length) {
    return (
      <div className="py-12 text-center text-sm text-neutral-500">
        No verified wallet receipts in this period yet. Approve pending wallet orders to populate distribution.
      </div>
    );
  }

  return (
    <div className="grid items-center gap-6 sm:grid-cols-[220px_1fr]">
      <div className="relative mx-auto flex h-[210px] w-[210px] items-center justify-center">
        <svg viewBox={`0 0 ${size} ${size}`} className="h-full w-full -rotate-90">
          <circle cx={cx} cy={cy} r={r} fill="none" stroke="#1b1b1b" strokeWidth={strokeW} />
          {slices.map((s) => (
            <circle
              key={s.payment_account_id}
              cx={cx}
              cy={cy}
              r={r}
              fill="none"
              stroke={s.color}
              strokeWidth={hoverIdx === s.idx ? strokeW + 5 : strokeW}
              strokeDasharray={`${s.len} ${circumference}`}
              strokeDashoffset={-s.offset}
              className="chart-donut-segment cursor-pointer transition-all duration-200"
              onMouseEnter={() => setHoverIdx(s.idx)}
              onMouseLeave={() => setHoverIdx(null)}
              onClick={() => onSelectWallet?.(s)}
            />
          ))}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
          <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">
            {hovered ? hovered.label : 'Verified wallets'}
          </span>
          <span className="mt-1 text-sm font-extrabold text-white">
            {formatMoney(hovered ? hovered.received_amount : totalReceived, currency)}
          </span>
          {hovered && <span className="mt-0.5 text-[11px] text-saffron">{hovered.share_pct}%</span>}
        </div>
      </div>

      <div className="space-y-2">
        {slices.map((s) => (
          <button
            key={s.payment_account_id}
            type="button"
            onMouseEnter={() => setHoverIdx(s.idx)}
            onMouseLeave={() => setHoverIdx(null)}
            onClick={() => onSelectWallet?.(s)}
            className={`flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left text-xs transition ${
              hoverIdx === s.idx
                ? 'border-saffron/60 bg-neutral-900'
                : 'border-neutral-800 bg-neutral-950 hover:border-neutral-700'
            }`}
          >
            <span className="flex items-center gap-2 font-semibold text-neutral-200">
              <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: s.color }} />
              <span>{s.label}</span>
              <span className="text-neutral-500">({s.received_count} verified)</span>
            </span>
            <span className="text-right">
              <span className="font-bold text-white">{formatMoney(s.received_amount, currency)}</span>
              <span className="ml-2 text-saffron">{s.share_pct}%</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function RingBreakdownChart({
  items = [],
  centerLabel = 'Total',
  centerValue = '0',
  emptyText = 'No breakdown data yet.',
  onSelectItem,
}) {
  const [hoverIdx, setHoverIdx] = useState(null);
  const size = 196;
  const cx = size / 2;
  const cy = size / 2;
  const r = 68;
  const strokeW = 24;
  const circumference = 2 * Math.PI * r;

  const slices = useMemo(() => {
    const valid = items.filter((it) => Number(it.value || 0) > 0);
    const sum = valid.reduce((acc, it) => acc + Number(it.value || 0), 0);
    if (sum <= 0) return [];
    let offset = 0;
    return valid.map((it, idx) => {
      const val = Number(it.value || 0);
      const pct = ((val / sum) * 100).toFixed(1);
      const len = (val / sum) * circumference;
      const slice = {
        ...it,
        idx,
        pct,
        color: it.color || DOUGHNUT_COLORS[idx % DOUGHNUT_COLORS.length],
        len,
        offset,
      };
      offset += len;
      return slice;
    });
  }, [items, circumference]);

  const hovered = hoverIdx != null ? slices[hoverIdx] : null;

  if (!slices.length) {
    return <div className="py-10 text-center text-sm text-neutral-500">{emptyText}</div>;
  }

  return (
    <div className="grid items-center gap-5 sm:grid-cols-[200px_1fr]">
      <div className="relative mx-auto flex h-[196px] w-[196px] items-center justify-center">
        <svg viewBox={`0 0 ${size} ${size}`} className="h-full w-full -rotate-90">
          <circle cx={cx} cy={cy} r={r} fill="none" stroke="#181818" strokeWidth={strokeW} />
          {slices.map((s) => (
            <circle
              key={s.id}
              cx={cx}
              cy={cy}
              r={r}
              fill="none"
              stroke={s.color}
              strokeWidth={hoverIdx === s.idx ? strokeW + 5 : strokeW}
              strokeDasharray={`${s.len} ${circumference}`}
              strokeDashoffset={-s.offset}
              className="chart-donut-segment cursor-pointer transition-all duration-200"
              onMouseEnter={() => setHoverIdx(s.idx)}
              onMouseLeave={() => setHoverIdx(null)}
              onClick={() => onSelectItem?.(s)}
            />
          ))}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-5 text-center">
          <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">
            {hovered ? hovered.label : centerLabel}
          </span>
          <span className="mt-1 text-sm font-extrabold text-white">
            {hovered ? (hovered.displayValue ?? hovered.value) : centerValue}
          </span>
          {hovered && <span className="mt-0.5 text-[11px] text-saffron">{hovered.pct}%</span>}
        </div>
      </div>

      <div className="space-y-2">
        {slices.map((s) => (
          <button
            key={s.id}
            type="button"
            onMouseEnter={() => setHoverIdx(s.idx)}
            onMouseLeave={() => setHoverIdx(null)}
            onClick={() => onSelectItem?.(s)}
            className={`flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left text-xs transition ${
              hoverIdx === s.idx
                ? 'border-saffron/60 bg-neutral-900'
                : 'border-neutral-800 bg-neutral-950 hover:border-neutral-700'
            }`}
          >
            <span className="flex min-w-0 items-center gap-2 font-semibold text-neutral-200">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: s.color }} />
              <span className="truncate">{s.label}</span>
              {s.sub && <span className="shrink-0 text-neutral-500">({s.sub})</span>}
            </span>
            <span className="shrink-0 text-right">
              <span className="font-bold text-white">{s.displayValue ?? s.value}</span>
              <span className="ml-2 text-saffron">{s.pct}%</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function HorizontalBarPattern({ items = [], emptyText = 'No records to compare.', onSelectItem }) {
  const maxVal = useMemo(() => Math.max(...items.map((it) => Number(it.value || 0)), 1), [items]);
  if (!items.length) {
    return <div className="py-10 text-center text-sm text-neutral-500">{emptyText}</div>;
  }
  return (
    <div className="space-y-3">
      {items.map((it, idx) => {
        const val = Number(it.value || 0);
        const widthPct = Math.max(val > 0 ? 4 : 0, Math.min(100, (val / maxVal) * 100));
        const color = it.color || DOUGHNUT_COLORS[idx % DOUGHNUT_COLORS.length];
        return (
          <button
            key={it.id}
            type="button"
            onClick={() => onSelectItem?.(it)}
            className="block w-full rounded-xl border border-neutral-800/80 bg-neutral-950 p-3 text-left transition hover:border-saffron/50"
          >
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="truncate font-semibold text-neutral-200">
                {it.label}
                {it.sub ? <span className="ml-2 font-normal text-neutral-500">{it.sub}</span> : null}
              </span>
              <span className="shrink-0 font-bold text-white">{it.displayValue ?? it.value}</span>
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-neutral-900">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{ width: `${widthPct}%`, backgroundColor: color }}
              />
            </div>
          </button>
        );
      })}
    </div>
  );
}
