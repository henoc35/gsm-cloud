import { useMemo, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowDown, ArrowLeft, ArrowUp, ExternalLink, Search } from 'lucide-react';
import { Dl, ErrorBox, Loading, Meter, Status } from '../components/ui';
import { ago, fmtDate, fmtDateTime, money } from '../format';
import { t } from '../i18n';
import { pget, type PortalPanel, type PortalServer } from './api';

export interface FleetSummary { total: number; online: number; offline: number; provisioning: number; error: number; sites: number; hot: number }
interface FleetAnswer { panels: PortalPanel[]; servers: PortalServer[]; summary: FleetSummary }
interface Sample { at: string; status: string; cpu_pct: number | null; mem_pct: number | null; disk_pct: number | null }
interface ServerDetail extends PortalServer {
  created_at: string; panel_version: string | null; removed_at: string | null;
  panel: PortalPanel | null; history: Sample[];
  billing: { included: boolean | null; monthly_cents: number; currency: string } | null;
}

type SortKey = 'name' | 'status' | 'cpu_pct' | 'mem_pct' | 'disk_pct' | 'sites_count' | 'last_seen_at';

function Tile({ label, value, tone, onClick, active }: { label: string; value: ReactNode; tone?: string; onClick?: () => void; active?: boolean }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={`card flex flex-col items-start p-4 text-left transition-colors duration-150 hover:border-brand-400 focus-visible:outline-2 focus-visible:outline-brand-500 ${active ? 'border-brand-600 ring-1 ring-brand-600' : ''}`}>
      <span className={`font-display text-2xl font-semibold ${tone ?? ''}`}>{value}</span>
      <span className="text-xs text-stone-500">{label}</span>
    </button>
  );
}

/** The customer's fleet: summary tiles that filter, search, installation filter and a sortable list. */
export function Fleet({ panels }: { panels: PortalPanel[] }) {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [panel, setPanel] = useState('');
  const [sort, setSort] = useState<SortKey>('name');
  const [order, setOrder] = useState<'asc' | 'desc'>('asc');
  const params = new URLSearchParams();
  if (q.trim()) params.set('q', q.trim());
  if (status) params.set('status', status);
  if (panel) params.set('panel_id', panel);
  params.set('sort', sort); params.set('order', order);
  const qs = params.toString();
  const fleet = useQuery({ queryKey: ['portal-fleet', qs], queryFn: () => pget<FleetAnswer>(`/servers?${qs}`), refetchInterval: 30_000, placeholderData: (prev) => prev });
  const s = fleet.data?.summary;
  const panelName = useMemo(() => new Map(panels.map((p) => [p.id, p.label ?? t('Installation {id}', { id: p.id })])), [panels]);
  const head = (key: SortKey, label: string, className = '') => {
    const on = sort === key;
    return (
      <th className={`py-2 font-medium ${className}`} aria-sort={on ? (order === 'asc' ? 'ascending' : 'descending') : 'none'}>
        <button type="button" className="inline-flex items-center gap-1 hover:text-stone-800" onClick={() => { if (on) setOrder(order === 'asc' ? 'desc' : 'asc'); else { setSort(key); setOrder(key === 'name' || key === 'status' ? 'asc' : 'desc'); } }}>
          {label}{on && (order === 'asc' ? <ArrowUp className="h-3 w-3" aria-hidden /> : <ArrowDown className="h-3 w-3" aria-hidden />)}
        </button>
      </th>
    );
  };
  const toggle = (v: string) => setStatus(status === v ? '' : v);
  return (
    <section className="space-y-4" aria-label={t('Fleet')}>
      {s && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <Tile label={t('Servers')} value={s.total} onClick={() => setStatus('')} active={!status} />
          <Tile label={t('Online')} value={s.online} tone="text-emerald-700" onClick={() => toggle('online')} active={status === 'online'} />
          <Tile label={t('Offline')} value={s.offline + s.error} tone={s.offline + s.error ? 'text-red-700' : ''} onClick={() => toggle('offline')} active={status === 'offline'} />
          <Tile label={t('Waiting')} value={s.provisioning} onClick={() => toggle('provisioning')} active={status === 'provisioning'} />
          <Tile label={t('Hosted sites')} value={s.sites} />
        </div>
      )}
      {s && s.hot > 0 && (
        <p className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900" role="status">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />{t('{n} server(s) above 90 % of CPU, memory or disk.', { n: s.hot })}
          <button type="button" className="ml-auto underline" onClick={() => { setSort('disk_pct'); setOrder('desc'); }}>{t('Show them first')}</button>
        </p>
      )}
      <div className="card p-0">
        <div className="flex flex-wrap items-center gap-2 border-b border-stone-200 p-3">
          <label className="relative min-w-48 flex-1">
            <span className="sr-only">{t('Search')}</span>
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-stone-400" aria-hidden />
            <input className="input pl-8" type="search" placeholder={t('Name or IP address')} value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          <select className="input w-auto" aria-label={t('Status')} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">{t('All statuses')}</option>
            <option value="online">{t('Online')}</option><option value="offline">{t('Offline')}</option>
            <option value="provisioning">{t('Waiting')}</option><option value="error">{t('Error')}</option>
          </select>
          {panels.length > 1 && (
            <select className="input w-auto" aria-label={t('Installation')} value={panel} onChange={(e) => setPanel(e.target.value)}>
              <option value="">{t('All installations')}</option>
              {panels.map((p) => <option key={p.id} value={p.id}>{panelName.get(p.id)}</option>)}
            </select>
          )}
        </div>
        {fleet.isLoading ? <div className="p-4"><Loading /></div> : fleet.error ? <div className="p-4"><ErrorBox error={fleet.error} /></div> : !fleet.data!.servers.length ? (
          <p className="p-4 text-sm text-stone-500">{s?.total ? t('No server matches these filters.') : t('No server yet: connect an installation below, its servers appear here within a few minutes.')}</p>
        ) : (
          <>
          <ul className="divide-y divide-stone-100 md:hidden">
            {fleet.data!.servers.map((x) => (
              <li key={x.id}>
                <Link to={`/app/serveurs/${x.id}`} className="block px-4 py-3 hover:bg-stone-50">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate font-medium text-brand-700">{x.name}</div>
                      <div className="text-xs text-stone-500">{x.ip ?? '—'} · {t('{n} site(s)', { n: x.sites_count })}</div>
                    </div>
                    <Status value={x.status} />
                  </div>
                  {x.cpu_pct != null && (
                    <div className="mt-2 grid grid-cols-3 gap-2 text-[11px] text-stone-500">
                      <div>CPU<Meter value={x.cpu_pct} label="CPU" /></div>
                      <div>{t('Memory')}<Meter value={x.mem_pct} label={t('Memory')} /></div>
                      <div>{t('Disk')}<Meter value={x.disk_pct} label={t('Disk')} /></div>
                    </div>
                  )}
                </Link>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-stone-100 text-left text-xs text-stone-500">
                {head('name', t('Server'), 'pl-4')}{head('status', t('Status'))}{head('sites_count', t('Sites'))}
                {head('cpu_pct', 'CPU', 'w-32')}{head('mem_pct', t('Memory'), 'w-32')}{head('disk_pct', t('Disk'), 'w-32')}{head('last_seen_at', t('Last contact'), 'pr-4')}
              </tr></thead>
              <tbody className="divide-y divide-stone-100">
                {fleet.data!.servers.map((x) => (
                  <tr key={x.id} className="hover:bg-stone-50">
                    <td className="py-2 pl-4">
                      <Link to={`/app/serveurs/${x.id}`} className="font-medium text-brand-700 hover:underline">{x.name}</Link>
                      <div className="text-xs text-stone-500">{x.ip ?? '—'}{panels.length > 1 && <> · {panelName.get(x.panel_id)}</>}</div>
                    </td>
                    <td><Status value={x.status} /></td>
                    <td className="tabular">{x.sites_count}</td>
                    <td className="pr-3"><Meter value={x.cpu_pct} label="CPU" /></td>
                    <td className="pr-3"><Meter value={x.mem_pct} label={t('Memory')} /></td>
                    <td className="pr-3"><Meter value={x.disk_pct} label={t('Disk')} /></td>
                    <td className="pr-4 text-xs text-stone-600" title={fmtDateTime(x.last_seen_at)}>{x.last_seen_at ? ago(x.last_seen_at) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </div>
    </section>
  );
}

const SERIES: { key: 'cpu_pct' | 'mem_pct' | 'disk_pct'; label: string; color: string }[] = [
  { key: 'cpu_pct', label: 'CPU', color: 'var(--nv-shell)' },
  { key: 'mem_pct', label: t('Memory'), color: 'var(--nv-accent)' },
  { key: 'disk_pct', label: t('Disk'), color: 'var(--nv-ok)' },
];

/** 24-hour load lines (0-100 %), one sample every 5 minutes at most; gaps where the server did not report. */
function LoadChart({ history }: { history: Sample[] }) {
  const W = 640, H = 180, P = { l: 34, r: 8, t: 8, b: 22 };
  const end = Date.now(), start = end - 24 * 3600_000;
  const x = (iso: string) => P.l + ((new Date(iso).getTime() - start) / (end - start)) * (W - P.l - P.r);
  const y = (v: number) => P.t + (1 - v / 100) * (H - P.t - P.b);
  const path = (key: 'cpu_pct' | 'mem_pct' | 'disk_pct') => {
    let d = ''; let prev = 0;
    for (const s of history) {
      const v = s[key];
      if (v == null) { prev = 0; continue; }
      const tms = new Date(s.at).getTime();
      d += `${!prev || tms - prev > 16 * 60_000 ? 'M' : 'L'}${x(s.at).toFixed(1)},${y(v).toFixed(1)}`;
      prev = tms;
    }
    return d;
  };
  if (!history.some((s) => s.cpu_pct != null || s.mem_pct != null || s.disk_pct != null)) return <p className="text-sm text-stone-500">{t('No load measured over the last 24 hours: the load is recorded every 5 minutes while the server reports.')}</p>;
  const ticks = [0, 6, 12, 18, 24].map((h) => start + h * 3600_000);
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={t('CPU, memory and disk load over the last 24 hours')}>
        {[0, 50, 100].map((v) => (
          <g key={v}>
            <line x1={P.l} x2={W - P.r} y1={y(v)} y2={y(v)} stroke="var(--nv-line)" strokeDasharray={v === 0 ? undefined : '3 3'} />
            <text x={P.l - 6} y={y(v) + 3} textAnchor="end" fontSize="10" fill="var(--nv-ink-muted)">{v} %</text>
          </g>
        ))}
        {ticks.map((tm, i) => <text key={tm} x={x(new Date(tm).toISOString())} y={H - 6} textAnchor={i === 0 ? 'start' : i === ticks.length - 1 ? 'end' : 'middle'} fontSize="10" fill="var(--nv-ink-muted)">{new Date(tm).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</text>)}
        {SERIES.map((s) => <path key={s.key} d={path(s.key)} fill="none" stroke={s.color} strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" />)}
      </svg>
      <figcaption className="mt-1 flex flex-wrap gap-4 text-xs text-stone-600">
        {SERIES.map((s) => <span key={s.key} className="inline-flex items-center gap-1.5"><span className="h-0.5 w-4 rounded" style={{ background: s.color }} aria-hidden />{s.label}</span>)}
      </figcaption>
    </figure>
  );
}

export function ServerPage() {
  const { id } = useParams();
  const q = useQuery({ queryKey: ['portal-server', id], queryFn: () => pget<ServerDetail>(`/servers/${id}`), refetchInterval: 60_000 });
  const back = <Link to="/app/serveurs" className="inline-flex items-center gap-1 text-sm text-stone-600 hover:text-stone-900"><ArrowLeft className="h-4 w-4" aria-hidden />{t('Fleet')}</Link>;
  if (q.isLoading) return <div className="space-y-4">{back}<Loading /></div>;
  if (q.error) return <div className="space-y-4">{back}<ErrorBox error={q.error} /></div>;
  const s = q.data!;
  const p = s.panel;
  return (
    <div className="space-y-5">
      {back}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex flex-wrap items-center gap-3 font-display text-2xl font-semibold">{s.name}<Status value={s.status} /></h1>
          <p className="text-sm text-stone-500">{s.ip ?? t('IP address not reported')}{s.region && <> · {s.region}</>} · {s.last_seen_at ? t('last contact {when}', { when: ago(s.last_seen_at) }) : t('never contacted')}</p>
        </div>
        {p?.url && <a className="btn-primary" href={p.url} target="_blank" rel="noreferrer">{t('Open the panel')}<ExternalLink className="h-4 w-4" aria-hidden /></a>}
      </div>
      {s.status !== 'online' && s.status !== 'provisioning' && (
        <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900" role="alert">
          {t('This server is not answering. Check that it is powered on and that the Navirack agent runs ("gsm status" on the main server).')}
        </p>
      )}
      <div className="grid gap-4 md:grid-cols-3">
        {[['CPU', s.cpu_pct], [t('Memory'), s.mem_pct], [t('Disk'), s.disk_pct]].map(([label, v]) => (
          <div key={label as string} className="card p-4">
            <div className="text-xs text-stone-500">{label}</div>
            <div className="font-display text-2xl font-semibold">{v == null ? '—' : `${Math.round(v as number)} %`}</div>
            {v != null && (
              <div className={`mt-2 h-1.5 overflow-hidden rounded-full ${(v as number) >= 90 ? 'bg-red-100' : (v as number) >= 75 ? 'bg-amber-100' : 'bg-brand-100'}`}
                role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v as number)} aria-label={label as string}>
                <div className={`h-full rounded-full ${(v as number) >= 90 ? 'bg-red-600' : (v as number) >= 75 ? 'bg-amber-500' : 'bg-brand-600'}`} style={{ width: `${Math.min(100, v as number)}%` }} />
              </div>
            )}
          </div>
        ))}
      </div>
      <section className="card p-5">
        <h2 className="mb-3 font-display text-base font-semibold">{t('Load over 24 hours')}</h2>
        <LoadChart history={s.history} />
      </section>
      <div className="grid gap-4 md:grid-cols-2">
        <section className="card p-5">
          <h2 className="mb-3 font-display text-base font-semibold">{t('Server')}</h2>
          <Dl rows={[
            [t('Hosted sites'), s.sites_count],
            [t('Agent version'), s.agent_version ?? '—'],
            [t('Panel version'), s.panel_version ?? '—'],
            [t('Connected since'), fmtDate(s.created_at)],
            [t('Last contact'), fmtDateTime(s.last_seen_at)],
          ]} />
        </section>
        <section className="card p-5">
          <h2 className="mb-3 font-display text-base font-semibold">{t('Installation and billing')}</h2>
          <Dl rows={[
            [t('Installation'), p ? (p.label ?? t('Installation {id}', { id: p.id })) : '—'],
            [t('Panel'), p?.url ? <a className="text-brand-700 underline" href={p.url} target="_blank" rel="noreferrer">{p.url}</a> : '—'],
            [t('Servers in it'), p?.servers_count ?? '—'],
            [t('Billing'), !s.billing ? '—' : s.billing.included ? t('Included in your plan') : t('{amount} per month (extra server)', { amount: money(s.billing.monthly_cents, s.billing.currency) })],
          ]} />
        </section>
      </div>
    </div>
  );
}
