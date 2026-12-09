import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { AlertTriangle, ArrowDown, ArrowUp, ArrowUpDown, CheckCircle2, ChevronLeft, ChevronRight, CircleDashed, Clock, MinusCircle, X, XCircle } from 'lucide-react';
import { ApiError, type CustomerRef } from '../api';
import { fmtDate, fmtDateTime, money, utc } from '../format';
import { t } from '../i18n';

// ---------- statuses: icon + label + colour, so colour is never the only signal ----------
type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'muted';
const TONE: Record<Tone, [string, typeof CheckCircle2]> = {
  ok: ['text-emerald-700 border-emerald-700/45', CheckCircle2],
  warn: ['text-amber-700 border-amber-700/45', AlertTriangle],
  bad: ['text-red-700 border-red-700/45', XCircle],
  info: ['text-sky-700 border-sky-700/45', Clock],
  muted: ['text-stone-600 border-stone-300', MinusCircle],
};
const STATUS: Record<string, [string, Tone]> = {
  // customers / subscriptions
  trialing: [t('Trial'), 'info'], active: [t('Active'), 'ok'], past_due: [t('Unpaid'), 'warn'], suspended: [t('Suspended'), 'bad'], closed: [t('Closed'), 'muted'],
  canceled: [t('Cancelled'), 'muted'],
  // invoices
  draft: [t('Draft'), 'muted'], open: [t('To pay'), 'info'], paid: [t('Paid'), 'ok'], void: [t('Voided'), 'muted'], uncollectible: [t('Uncollectible'), 'bad'],
  // payments
  succeeded: [t('Succeeded'), 'ok'], failed: [t('Failed'), 'bad'], refunded: [t('Refunded'), 'muted'], pending: [t('Pending'), 'info'],
  // servers / panels
  online: [t('Online'), 'ok'], offline: [t('Offline'), 'bad'], provisioning: [t('Creating…'), 'info'], error: [t('Error'), 'bad'],
  running: [t('In service'), 'ok'], upgrading: [t('Updating…'), 'info'], restarting: [t('Restarting…'), 'info'],
  // licences
  expired: [t('Expired'), 'warn'], revoked: [t('Revoked'), 'bad'], unsigned: [t('To sign'), 'info'],
  // alerts
  info: ['Info', 'info'], warning: [t('Warning'), 'warn'], critical: [t('Critical'), 'bad'], resolved: [t('Resolved'), 'ok'],
};
export const statusLabel = (v: string) => STATUS[v]?.[0] ?? v;
export function Status({ value, label }: { value: string; label?: string }) {
  const [text, tone] = STATUS[value] ?? [value, 'muted' as Tone];
  const [cls, Icon] = TONE[tone];
  return (
    <span className={`inline-flex items-center gap-1 rounded-sm border bg-surface py-px pr-2 pl-1.5 text-xs font-semibold whitespace-nowrap ${cls}`}>
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />{label ?? text}
    </span>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-lg font-semibold tracking-tight md:text-xl">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-stone-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-lg border border-dashed border-stone-300 bg-surface/60 p-6 text-center text-sm text-stone-500">{children}</div>;
}

export function Loading({ label = t('Loading') }: { label?: string }) {
  return (
    <div className="space-y-2 py-2" aria-busy="true" role="status" aria-label={label}>
      <div className="h-4 w-1/4 animate-pulse rounded bg-stone-200/70" />
      <div className="h-20 animate-pulse rounded-lg bg-stone-200/50" />
      <div className="h-20 animate-pulse rounded-lg bg-stone-200/40" />
    </div>
  );
}

export function ErrorBox({ error }: { error: unknown }) {
  if (!error) return null;
  const msg = error instanceof ApiError || error instanceof Error ? error.message : String(error);
  return <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{msg}</div>;
}

/** Wraps a query: skeleton while loading, error box on failure. */
export function Q<T>({ q, children }: { q: { data: T | undefined; isLoading: boolean; error: unknown }; children: (d: T) => ReactNode }) {
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  if (q.data === undefined) return null;
  return <>{children(q.data)}</>;
}

/** Date in Africa/Abidjan with the UTC instant on hover. */
export function When({ iso, date }: { iso?: string | null; date?: boolean }) {
  if (!iso) return <span className="text-stone-400">—</span>;
  return <time dateTime={iso} title={utc(iso)} className="whitespace-nowrap">{date ? fmtDate(iso) : fmtDateTime(iso)}</time>;
}
export function Money({ cents, currency, className = '' }: { cents: number | null | undefined; currency?: string; className?: string }) {
  return <span className={`tabular whitespace-nowrap ${className}`}>{money(cents, currency)}</span>;
}

export const customerId = (c: CustomerRef) => (c && typeof c === 'object' ? c.id : c);
export function CustomerLink({ c }: { c: CustomerRef }) {
  if (c == null) return <span className="text-stone-400">—</span>;
  const id = customerId(c);
  const label = typeof c === 'object' ? c.company || c.name || c.email || `#${c.id}` : `#${c}`;
  const sub = typeof c === 'object' && (c.company || c.name) ? c.email : null;
  return (
    <Link to={`/clients/${id}`} className="block min-w-0 text-brand-700 hover:underline">
      <span className="block truncate">{label}</span>
      {sub && <span className="block truncate text-xs text-stone-500">{sub}</span>}
    </Link>
  );
}

// ---------- toasts ----------
type Toast = { id: number; text: string; tone: 'ok' | 'error' };
const ToastCtx = createContext<(text: string, tone?: 'ok' | 'error') => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((text: string, tone: 'ok' | 'error' = 'ok') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 5000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed right-4 bottom-4 left-4 z-[60] flex flex-col items-end gap-2 sm:left-auto" aria-live="polite" role="status">
        {toasts.map((t) => (
          <div key={t.id} className={`pointer-events-auto rounded-md px-3.5 py-2 text-sm shadow-lg ${t.tone === 'ok' ? 'bg-inverse text-on-inverse' : 'bg-red-700 text-on-status'}`}>{t.text}</div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

// ---------- dialog (native <dialog>: focus trap, Escape, top layer) ----------
export function Modal({ open, onClose, title, children, wide, footer }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean; footer?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current; if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} aria-labelledby={titleId} onClose={onClose} onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
      className={`w-[calc(100%-2rem)] ${wide ? 'max-w-2xl' : 'max-w-lg'} rounded-lg border border-stone-200 bg-surface p-0 text-stone-900 shadow-xl`}>
      {open && (
        <div className="max-h-[85vh] overflow-y-auto p-5">
          <div className="mb-4 flex items-start justify-between gap-3">
            <h2 id={titleId} className="font-semibold">{title}</h2>
            <button type="button" className="rounded p-0.5 text-stone-400 hover:text-stone-700 focus-visible:outline-2 focus-visible:outline-brand-500" onClick={onClose} aria-label={t('Close')}><X className="h-4 w-4" /></button>
          </div>
          {children}
          {footer && <div className="mt-5 flex flex-wrap justify-end gap-2">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}

export function Field({ label, htmlFor, hint, children }: { label: string; htmlFor: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div>
      <label className="label" htmlFor={htmlFor}>{label}</label>
      {children}
      {hint && <p className="mt-1 text-xs text-stone-500">{hint}</p>}
    </div>
  );
}

/** Definition list in two columns (identity blocks). */
export function Dl({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[minmax(7rem,max-content)_1fr] gap-x-4 gap-y-1.5 text-sm">
      {rows.map(([k, v]) => <div key={k} className="contents"><dt className="text-stone-500">{k}</dt><dd>{v ?? '—'}</dd></div>)}
    </dl>
  );
}

/** Horizontal meter: fill carries severity, the track is a lighter step of the same ramp; value printed beside. */
export function Meter({ value, label }: { value: number | null | undefined; label: string }) {
  if (value == null) return <span className="text-xs text-stone-400">—</span>;
  const v = Math.max(0, Math.min(100, value));
  const [fill, track] = v >= 90 ? ['bg-red-600', 'bg-red-100'] : v >= 75 ? ['bg-amber-500', 'bg-amber-100'] : ['bg-brand-600', 'bg-brand-100'];
  return (
    <div className="flex items-center gap-1.5" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v)} aria-label={label}>
      <div className={`h-1.5 w-14 overflow-hidden rounded-full ${track}`}><div className={`h-full rounded-full ${fill}`} style={{ width: `${v}%` }} /></div>
      <span className={`tabular w-9 text-right text-xs ${v >= 90 ? 'font-semibold text-red-700' : 'text-stone-600'}`}>{Math.round(v)}&nbsp;%</span>
    </div>
  );
}

// ---------- data table ----------
export interface Column<T> {
  key: string; header: ReactNode; cell: (row: T) => ReactNode; sort?: string; className?: string; align?: 'right';
  /** Hidden below this breakpoint (keeps tablets readable). */ hideBelow?: 'sm' | 'md' | 'lg' | 'xl';
}
const HIDE = { sm: 'hidden sm:table-cell', md: 'hidden md:table-cell', lg: 'hidden lg:table-cell', xl: 'hidden xl:table-cell' };

/**
 * Compact table. Rows with `href` are focusable: ↑/↓ move between rows, Enter opens. Sortable headers are buttons
 * exposing aria-sort.
 */
export function DataTable<T>({ rows, columns, rowKey, href, sort, order, onSort, caption, empty = t('No items.') }: {
  rows: T[]; columns: Column<T>[]; rowKey: (r: T) => string | number; href?: (r: T) => string;
  sort?: string; order?: 'asc' | 'desc'; onSort?: (field: string) => void; caption: string; empty?: ReactNode;
}) {
  const nav = useNavigate();
  const onKey = (e: KeyboardEvent<HTMLTableRowElement>, r: T) => {
    const tr = e.currentTarget;
    if (e.key === 'ArrowDown') { e.preventDefault(); (tr.nextElementSibling as HTMLElement | null)?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); (tr.previousElementSibling as HTMLElement | null)?.focus(); }
    else if (e.key === 'Enter' && href && e.target === tr) nav(href(r));
  };
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <div className="card overflow-x-auto">
      <table className="w-full min-w-[36rem]">
        <caption className="sr-only">{caption}{href ? t(' : up and down arrows to browse, Enter to open') : ''}</caption>
        <thead className="bg-stone-50/80">
          <tr>
            {columns.map((c) => {
              const active = c.sort && sort === c.sort;
              const Icon = active ? (order === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown;
              return (
                <th key={c.key} scope="col" className={`th ${c.align === 'right' ? 'text-right' : ''} ${c.hideBelow ? HIDE[c.hideBelow] : ''}`}
                  aria-sort={active ? (order === 'asc' ? 'ascending' : 'descending') : undefined}>
                  {c.sort && onSort ? (
                    <button type="button" onClick={() => onSort(c.sort!)} className={`inline-flex items-center gap-1 rounded hover:text-stone-800 focus-visible:outline-2 focus-visible:outline-brand-500 ${active ? 'text-stone-800' : ''}`}>
                      {c.header}<Icon className={`h-3 w-3 ${active ? '' : 'opacity-40'}`} aria-hidden />
                    </button>
                  ) : c.header}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={rowKey(r)} data-row tabIndex={href ? 0 : undefined} onKeyDown={href ? (e) => onKey(e, r) : undefined}
              onClick={href ? (e) => { if (!(e.target as HTMLElement).closest('a,button,input,select,label')) nav(href(r)); } : undefined}
              className={href ? 'cursor-pointer hover:bg-stone-50' : ''}>
              {columns.map((c) => <td key={c.key} className={`td ${c.align === 'right' ? 'text-right' : ''} ${c.hideBelow ? HIDE[c.hideBelow] : ''} ${c.className ?? ''}`}>{c.cell(r)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Pagination({ page, perPage, total, onPage }: { page: number; perPage: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / perPage));
  const from = total ? (page - 1) * perPage + 1 : 0, to = Math.min(total, page * perPage);
  return (
    <nav className="mt-2 flex items-center justify-between gap-2 text-sm text-stone-600" aria-label="Pagination">
      <span className="tabular">{from}–{to} sur {new Intl.NumberFormat('fr-FR').format(total)}</span>
      <div className="flex items-center gap-1">
        <button type="button" className="btn-ghost btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label={t('Previous page')}><ChevronLeft className="h-4 w-4" /></button>
        <span className="tabular px-1" aria-current="page">Page {page} / {pages}</span>
        <button type="button" className="btn-ghost btn-sm" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label={t('Next page')}><ChevronRight className="h-4 w-4" /></button>
      </div>
    </nav>
  );
}

/** Filter row above a list: one line, left-aligned. */
export function Filters({ children, onSubmit }: { children: ReactNode; onSubmit?: () => void }) {
  return (
    <form role="search" className="mb-3 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); onSubmit?.(); }}>
      {children}
    </form>
  );
}

/** Tab bar driven by the URL (each tab is a link, so it is bookmarkable and keyboard-native). */
export function TabBar({ tabs, current, base }: { tabs: [string, string, number?][]; current: string; base: string }) {
  return (
    <nav aria-label="Sections" className="-mx-4 mb-4 flex gap-1 overflow-x-auto border-b border-stone-200 px-4 [scrollbar-width:none] lg:mx-0 lg:px-0">
      {tabs.map(([key, label, count]) => (
        <Link key={key} to={key === tabs[0][0] ? base : `${base}/${key}`} aria-current={current === key ? 'page' : undefined}
          className={`-mb-px border-b-2 px-2.5 py-2 text-sm whitespace-nowrap focus-visible:outline-2 focus-visible:outline-brand-500 ${current === key ? 'border-brand-600 font-medium text-stone-900' : 'border-transparent text-stone-500 hover:text-stone-800'}`}>
          {label}{count != null && <span className="tabular ml-1 rounded bg-stone-100 px-1 text-[11px] text-stone-600">{count}</span>}
        </Link>
      ))}
    </nav>
  );
}

/** Destructive action confirmed by typing a value (e.g. the customer's e-mail). */
export function useTyped(expected: string) {
  const [typed, setTyped] = useState('');
  return { typed, setTyped, ok: typed.trim().toLowerCase() === expected.trim().toLowerCase() };
}

export function Placeholder({ icon = <CircleDashed className="h-4 w-4" />, children }: { icon?: ReactNode; children: ReactNode }) {
  return <p className="flex items-center gap-2 text-sm text-stone-500">{icon}{children}</p>;
}

export function SectionCard({ title, actions, children, className = '' }: { title: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card p-4 ${className}`}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

/** Saves a text as a file download (unsigned licence request, JSON exports). */
export function downloadText(name: string, text: string, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function CopyButton({ text, label = t('Copy') }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="btn-ghost btn-sm" onClick={async () => { try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); } catch { /* clipboard blocked */ } }}>
      {done ? t('Copied') : label}
    </button>
  );
}
