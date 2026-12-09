import { useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { CheckCheck } from 'lucide-react';
import { get, items, post, queryClient, type Alert, type AuditEntry } from '../api';
import { useCan } from '../auth';
import { DataTable, ErrorBox, Filters, Loading, PageHeader, Pagination, Q, Status, useToast, When, type Column } from '../components/ui';
import { num } from '../format';
import { useList } from '../list';
import { SearchInput, Select } from './Customers';
import { t } from '../i18n';

/** Alert targets: `invoice:<id>`, `payment:<id>`, `server:<id>`, `licence:<id>`. */
function TargetLink({ target }: { target: string }) {
  const [kind, id] = target.split(':');
  const to = kind === 'invoice' ? `/factures/${id}` : kind === 'payment' ? `/paiements?q=${encodeURIComponent(id)}` : kind === 'server' ? `/serveurs?q=${encodeURIComponent(id)}` : kind === 'licence' ? `/licences?q=${encodeURIComponent(id)}` : null;
  return to ? <Link to={to} className="block font-mono text-[11px] text-brand-700 hover:underline">{target}</Link> : <span className="block font-mono text-[11px] text-stone-500">{target}</span>;
}

const KIND: Record<string, string> = { payment_failed: t('Payment failed'), server_offline: t('Server offline'), licence_expiry: t('Licence expiring soon'), licence_overuse: t('Licence overrun') };

export function AlertsPage() {
  const can = useCan();
  const toast = useToast();
  const q = useQuery({ queryKey: ['alerts'], queryFn: () => get<Alert[]>('/alerts'), refetchInterval: 60_000 });
  const [show, setShow] = useState<'open' | 'resolved' | ''>('open');
  const [level, setLevel] = useState('');
  const resolve = useMutation({ mutationFn: (id: Alert['id']) => post(`/alerts/${id}/resolve`), onSuccess: () => { toast(t('Alert resolved')); queryClient.invalidateQueries({ queryKey: ['alerts'] }); queryClient.invalidateQueries({ queryKey: ['dashboard'] }); } });
  const rank: Record<string, number> = { critical: 0, warning: 1, info: 2 };
  const cols: Column<Alert>[] = [
    { key: 'level', header: t('Level'), cell: (a) => a.resolved_at ? <Status value="resolved" /> : <Status value={a.level} /> },
    { key: 'kind', header: 'Type', cell: (a) => KIND[a.kind] ?? a.kind, hideBelow: 'md' },
    { key: 'message', header: 'Message', cell: (a) => <span className="block max-w-[36rem] min-w-[16rem] whitespace-normal">{a.message}{a.target && <TargetLink target={a.target} />}</span> },
    { key: 'created', header: t('Since'), cell: (a) => <When iso={a.created_at} /> },
    { key: 'resolved', header: t('Resolved'), cell: (a) => <When iso={a.resolved_at} />, hideBelow: 'lg' },
    ...(can('alert.resolve') ? [{ key: 'act', header: <span className="sr-only">{t('Actions')}</span>, align: 'right' as const, cell: (a: Alert) => !a.resolved_at && (
      <button className="btn-ghost btn-sm" disabled={resolve.isPending} onClick={() => resolve.mutate(a.id)}><CheckCheck className="h-3.5 w-3.5" aria-hidden />{t('Resolve')}</button>
    ) }] : []),
  ];
  return (
    <>
      <PageHeader title={t('Alerts')} subtitle={t('Failed payments, offline servers, licences close to expiry')} />
      <Filters>
        <Select id="al-show" label={t('Show')} value={show} onChange={(v) => setShow(v as typeof show)} all={t('All alerts')} options={[['open', t('Open')], ['resolved', t('Resolved')]]} />
        <Select id="al-level" label={t('Level')} value={level} onChange={setLevel} options={[['critical', t('Critical')], ['warning', t('Warning')], ['info', 'Info']]} />
      </Filters>
      <ErrorBox error={resolve.error} />
      <Q q={q}>{(d) => {
        const rows = items(d).filter((a) => (show === 'open' ? !a.resolved_at : show === 'resolved' ? !!a.resolved_at : true) && (!level || a.level === level))
          .sort((a, b) => (rank[a.level] ?? 9) - (rank[b.level] ?? 9) || Date.parse(b.created_at) - Date.parse(a.created_at));
        return <>
          <DataTable caption={t('Alerts')} rows={rows} columns={cols} rowKey={(a) => a.id} empty={show === 'open' ? t('No open alerts.') : t('No alerts.')} />
          <p className="mt-2 text-xs text-stone-500">{t('{count} alert(s) shown.', { count: num(rows.length) })}</p>
        </>;
      }}</Q>
    </>
  );
}

const actorName = (a: AuditEntry['actor']) => (!a ? t('system') : a.startsWith('system:') ? t('system ({value})', { value: a.slice(7) }) : a);

export function AuditPage() {
  const l = useList<AuditEntry>('audit', '/audit', { filters: ['actor', 'action', 'target', 'from', 'to'], perPage: 50 });
  const [open, setOpen] = useState<string | number | null>(null);
  const cols: Column<AuditEntry>[] = [
    { key: 'date', header: t('Date'), cell: (e) => <When iso={e.at} /> },
    { key: 'actor', header: t('Author'), cell: (e) => <span className="block max-w-[14rem] truncate">{actorName(e.actor)}</span> },
    { key: 'action', header: 'Action', cell: (e) => <code className="rounded bg-stone-100 px-1.5 text-xs">{e.action}</code> },
    { key: 'target', header: t('Target'), cell: (e) => <span className="font-mono text-xs">{e.target ?? '—'}</span> },
    { key: 'ip', header: 'IP', cell: (e) => <span className="font-mono text-xs text-stone-600">{e.ip ?? '—'}</span>, hideBelow: 'lg' },
    { key: 'details', header: t('Details'), cell: (e) => e.details == null || (typeof e.details === 'object' && !Object.keys(e.details as object).length) ? '—' : (
      open === e.id
        ? <span className="block"><button className="text-xs text-brand-700 underline" aria-expanded onClick={() => setOpen(null)}>{t('Hide')}</button><pre className="mt-1 max-w-[28rem] overflow-auto rounded bg-stone-50 p-2 font-mono text-[11px]">{JSON.stringify(e.details, null, 2)}</pre></span>
        : <button className="text-xs text-brand-700 underline" aria-expanded={false} onClick={() => setOpen(e.id)}>{t('Show')}</button>
    ) },
  ];
  const d = l.query.data;
  return (
    <>
      <PageHeader title={t('Audit log')} subtitle={t('Every write in the console is recorded (author, action, target, IP, details)')} />
      <Filters>
        <SearchInput label={t('Author (e-mail or id)')} value={l.params.actor} onChange={(actor) => l.set({ actor })} />
        <div><label className="label" htmlFor="au-action">Action</label><input id="au-action" className="input w-44 font-mono" placeholder={t('customer. or customer.suspend')} value={l.params.action} onChange={(e) => l.set({ action: e.target.value })} /></div>
        <div><label className="label" htmlFor="au-target">{t('Target')}</label><input id="au-target" className="input w-40 font-mono" value={l.params.target} onChange={(e) => l.set({ target: e.target.value })} /></div>
        <div><label className="label" htmlFor="au-from">{t('From')}</label><input id="au-from" type="date" className="input w-40" value={l.params.from} onChange={(e) => l.set({ from: e.target.value })} /></div>
        <div><label className="label" htmlFor="au-to">{t('To')}</label><input id="au-to" type="date" className="input w-40" value={l.params.to} onChange={(e) => l.set({ to: e.target.value })} /></div>
      </Filters>
      {l.query.isLoading ? <Loading /> : l.query.error ? <ErrorBox error={l.query.error} /> : d && (
        <div className={l.query.isFetching ? 'opacity-70' : ''}>
          <DataTable caption={t('Audit log')} rows={d.items} columns={cols} rowKey={(e) => e.id} empty={t('No entries for these filters.')} />
          <Pagination page={d.page} perPage={d.per_page} total={d.total} onPage={(page) => l.set({ page })} />
        </div>
      )}
    </>
  );
}
