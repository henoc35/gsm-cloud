import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { fmtDay } from '../format';
import { t } from '../i18n';

function useWidth(min = 240) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(min);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(min, Math.round(e.contentRect.width))));
    ro.observe(el); return () => ro.disconnect();
  }, [min]);
  return [ref, w] as const;
}

/** Smallest round value (1, 2, 2.5, 5 × 10^n) at or above v. */
function niceCeil(v: number) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

/**
 * Daily column chart (one series): one y-axis with three clean ticks, hairline grid, bars ≤ 24px with a 4px rounded
 * cap, tooltip on hover and on keyboard focus (← → move between days), and a table view for screen readers.
 */
export function DailyColumns({ title, points, format, formatAxis = format, summary, integer }: {
  title: string; points: { date: string; value: number }[]; format: (v: number) => string; formatAxis?: (v: number) => string; summary: string;
  /** Counts: keep the three ticks on whole numbers. */ integer?: boolean;
}) {
  const [box, w] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const H = 150, L = 52, R = 6, T = 8, B = 20;
  const raw = niceCeil(Math.max(...points.map((p) => p.value), 0) * 1.05);
  const top = integer ? Math.max(2, Math.ceil(raw / 2) * 2) : raw;
  const n = points.length || 1;
  const band = (w - L - R) / n;
  const bw = Math.max(2, Math.min(24, band - 2));
  const x = (i: number) => L + i * band + (band - bw) / 2;
  const y = (v: number) => T + (1 - v / top) * (H - T - B);
  const ticks = [0, top / 2, top];
  const hp = hover != null ? points[hover] : null;
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); setHover((h) => Math.min(n - 1, (h ?? -1) + 1)); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); setHover((h) => Math.max(0, (h ?? n) - 1)); }
    else if (e.key === 'Home') setHover(0); else if (e.key === 'End') setHover(n - 1);
    else if (e.key === 'Escape') setHover(null);
  };
  const bar = (i: number, v: number) => {
    const x0 = x(i), y0 = y(v), yb = y(0), r = Math.min(4, bw / 2, yb - y0);
    if (v <= 0) return '';
    return `M${x0},${yb}V${y0 + r}Q${x0},${y0} ${x0 + r},${y0}H${x0 + bw - r}Q${x0 + bw},${y0} ${x0 + bw},${y0 + r}V${yb}Z`;
  };
  return (
    <figure className="min-w-0">
      <figcaption className="mb-1 flex items-baseline justify-between gap-2">
        <span className="text-sm font-medium text-stone-800">{title}</span>
        <button type="button" className="text-xs text-stone-500 underline-offset-2 hover:underline" aria-expanded={table} onClick={() => setTable(!table)}>{table ? t('Show the chart') : t('Show the table')}</button>
      </figcaption>
      <p className="mb-2 text-xs text-stone-500">{summary}</p>
      {table ? (
        <div className="max-h-[150px] overflow-y-auto rounded border border-stone-100">
          <table className="w-full text-xs"><caption className="sr-only">{title}</caption>
            <thead><tr><th className="th py-1">{t('Day')}</th><th className="th py-1 text-right">{t('Value')}</th></tr></thead>
            <tbody>{points.map((p) => <tr key={p.date}><td className="td py-0.5">{fmtDay(p.date)}</td><td className="td tabular py-0.5 text-right">{format(p.value)}</td></tr>)}</tbody>
          </table>
        </div>
      ) : (
        <div ref={box} className="relative w-full overflow-hidden select-none" onMouseLeave={() => setHover(null)}
          onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); const i = Math.floor((e.clientX - r.left - L) / band); setHover(i >= 0 && i < n ? i : null); }}>
          <svg width={w} height={H} role="img" tabIndex={0} onKeyDown={onKey} onFocus={() => setHover((h) => h ?? n - 1)} onBlur={() => setHover(null)}
            aria-label={t('{title}. {summary}. Left and right arrows read each day.', { title, summary })}
            className="rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500">
            {ticks.map((v, i) => (
              <g key={i}>
                <line x1={L} x2={w - R} y1={y(v)} y2={y(v)} className={i === 0 ? 'stroke-stone-300' : 'stroke-stone-200'} strokeWidth={1} />
                <text x={L - 6} y={y(v) + 3} textAnchor="end" className="tabular fill-stone-500 text-[10px]">{formatAxis(v)}</text>
              </g>
            ))}
            {points.map((p, i) => <path key={p.date} d={bar(i, p.value)} className={hover === i ? 'fill-brand-500' : 'fill-chart'} />)}
            {points.length > 1 && <>
              <text x={x(0)} y={H - 5} className="fill-stone-500 text-[10px]">{fmtDay(points[0].date)}</text>
              <text x={x(n - 1) + bw} y={H - 5} textAnchor="end" className="fill-stone-500 text-[10px]">{fmtDay(points[n - 1].date)}</text>
            </>}
          </svg>
          {hp && (
            <div className="pointer-events-none absolute top-0 z-10 rounded-md border border-stone-200 bg-surface px-2 py-1 text-xs shadow-sm" role="status"
              style={{ left: Math.min(Math.max(x(hover!) - 50, 0), w - 120) }}>
              <div className="font-semibold text-stone-900 tabular">{format(hp.value)}</div>
              <div className="text-stone-500">{fmtDay(hp.date)}</div>
            </div>
          )}
        </div>
      )}
    </figure>
  );
}

/**
 * Tall segmented bar (one whole split into parts): each block prints its count when it fits; the legend names the
 * parts in block order; hover/focus and the accessible name give every part's count and share.
 */
export function Segmented({ parts, label }: { parts: { key: string; label: string; value: number; color: string; ink?: string }[]; label: string }) {
  const [box, w] = useWidth(200);
  const total = parts.reduce((s, p) => s + p.value, 0);
  const share = (v: number) => (total ? Math.round((v / total) * 100) : 0);
  const shown = parts.filter((p) => p.value > 0);
  const fits = (p: { value: number }) => total > 0 && (p.value / total) * w > String(p.value).length * 7 + 14;
  return (
    <div>
      <div ref={box} className="flex h-7 w-full gap-0.5" role="img" aria-label={`${label} : ${parts.map((p) => `${p.label} ${p.value} (${share(p.value)} %)`).join(', ')}`}>
        {total === 0 ? <div className="h-full w-full rounded bg-stone-100" /> : shown.map((p) => {
          return (
            <div key={p.key} title={`${p.label} : ${p.value} (${share(p.value)} %)`} className="flex h-full min-w-[3px] items-center rounded px-1.5 text-xs font-semibold tabular"
              style={{ flexGrow: p.value, flexBasis: 0, background: p.color, color: p.ink ?? 'var(--color-on-status)' }}>
              {fits(p) ? p.value : ''}
            </div>
          );
        })}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-600">
        {parts.map((p) => (
          <li key={p.key} className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: p.color }} aria-hidden />
            {p.label}{!fits(p) && <span className="tabular font-medium text-stone-900">{p.value}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
