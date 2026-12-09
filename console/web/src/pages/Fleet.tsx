import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { ExternalLink, RotateCw, ArrowUpCircle } from 'lucide-react';
import { post, queryClient, type Panel, type Server } from '../api';
import { useCan } from '../auth';
import { serverColumns } from '../components/billing';
import { CustomerLink, DataTable, ErrorBox, Field, Filters, Loading, Modal, PageHeader, Pagination, Status, useToast, type Column } from '../components/ui';
import { ago, num } from '../format';
import { useList } from '../list';
import { SearchInput, Select } from './Customers';
import { t } from '../i18n';

export function ServersPage() {
  const l = useList<Server>('servers', '/servers', { filters: ['status', 'region'], sort: 'last_seen_at', order: 'asc' });
  const d = l.query.data;
  return (
    <>
      <PageHeader title={t('Servers')} subtitle={d ? t('{value} managed servers · CPU, memory and disk at the agent\'s last report', { value: num(d.total) }) : undefined} />
      <Filters>
        <SearchInput label={t('Search')} placeholder={t('Name, IP, customer')} value={l.params.q} onChange={(q) => l.set({ q })} />
        <Select id="sv-status" label={t('Status')} value={l.params.status} onChange={(status) => l.set({ status })} options={[['online', t('Online')], ['offline', t('Offline')], ['provisioning', t('Creation')], ['error', t('Error')]]} />
        <div><label className="label" htmlFor="sv-region">{t('Region')}</label><input id="sv-region" className="input w-32" value={l.params.region} onChange={(e) => l.set({ region: e.target.value })} placeholder="ex. eu-west" /></div>
      </Filters>
      {l.query.isLoading ? <Loading /> : l.query.error ? <ErrorBox error={l.query.error} /> : d && (
        <div className={l.query.isFetching ? 'opacity-70' : ''}>
          <DataTable caption={t('Servers')} rows={d.items} columns={serverColumns()} rowKey={(s) => s.id} sort={l.sort} order={l.order} onSort={l.onSort} empty={t('No servers.')} />
          <Pagination page={d.page} perPage={d.per_page} total={d.total} onPage={(page) => l.set({ page })} />
          <p className="mt-2 text-xs text-stone-500">{t('Thresholds: orange at 75%, red at 90% (value shown as a number next to each bar).')}</p>
        </div>
      )}
    </>
  );
}

export function PanelsPage() {
  const can = useCan();
  const toast = useToast();
  const l = useList<Panel>('panels', '/panels', { filters: ['status', 'version'], sort: 'created_at' });
  const [upgrade, setUpgrade] = useState<Panel | null>(null);
  const [restart, setRestart] = useState<Panel | null>(null);
  const [version, setVersion] = useState('');
  const done = (msg: string) => { toast(msg); queryClient.invalidateQueries({ queryKey: ['panels'] }); setUpgrade(null); setRestart(null); setVersion(''); };
  const up = useMutation({ mutationFn: () => post(`/panels/${upgrade!.id}/upgrade`, { version: version.trim() }), onSuccess: () => done(t('Update started: the panel first, then its agents')) });
  const rs = useMutation({ mutationFn: () => post(`/panels/${restart!.id}/restart`), onSuccess: () => done(t('Restart requested')) });
  const cols: Column<Panel>[] = [
    { key: 'customer', header: t('Customer'), cell: (p) => <CustomerLink c={p.customer} /> },
    { key: 'url', header: t('Address'), cell: (p) => <a href={p.url} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-[18rem] items-center gap-1 font-mono text-xs text-brand-700 hover:underline"><span className="truncate">{p.url.replace(/^https?:\/\//, '')}</span><ExternalLink className="h-3 w-3 shrink-0" aria-hidden /><span className="sr-only">{t('(new tab)')}</span></a> },
    { key: 'version', header: 'Version', cell: (p) => <span className="font-mono text-xs">{p.version}{p.target_version && p.target_version !== p.version && <span className="text-sky-800"> → {p.target_version}</span>}</span> },
    { key: 'status', header: t('Status'), cell: (p) => <span className="flex flex-col items-start gap-0.5"><Status value={p.status} />{p.read_only && <span className="text-xs text-red-700">{t('read-only')}</span>}</span> },
    { key: 'servers', header: t('Servers'), align: 'right', cell: (p) => <span className="tabular">{p.servers_count ?? '—'}</span>, hideBelow: 'md' },
    { key: 'region', header: t('Region'), cell: (p) => p.region, hideBelow: 'md' },
    { key: 'seen', header: t('Seen'), cell: (p) => <time dateTime={p.last_seen_at ?? undefined} title={p.last_seen_at ?? 'jamais'} className="text-xs text-stone-600">{ago(p.last_seen_at)}</time>, hideBelow: 'lg' },
    ...(can('panel.manage') ? [{ key: 'actions', header: <span className="sr-only">{t('Actions')}</span>, align: 'right' as const, cell: (p: Panel) => (
      <span className="inline-flex gap-1">
        <button className="btn-ghost btn-sm" title={t('Update')} aria-label={t('Update the panel {url}', { url: p.url })} disabled={p.status === 'upgrading'} onClick={() => { setVersion(''); setUpgrade(p); }}><ArrowUpCircle className="h-3.5 w-3.5" aria-hidden /></button>
        <button className="btn-ghost btn-sm" title={t('Restart')} aria-label={t('Restart the panel {url}', { url: p.url })} disabled={p.status === 'restarting'} onClick={() => setRestart(p)}><RotateCw className="h-3.5 w-3.5" aria-hidden /></button>
      </span>
    ) }] : []),
  ];
  const d = l.query.data;
  return (
    <>
      <PageHeader title={t('Panels')} subtitle={t('Customers\' Navirack control planes, run by the cloud')} />
      <Filters>
        <SearchInput label={t('Search')} placeholder={t('Customer, address')} value={l.params.q} onChange={(q) => l.set({ q })} />
        <Select id="pn-status" label={t('Status')} value={l.params.status} onChange={(status) => l.set({ status })} options={[['running', t('In service')], ['provisioning', t('Creation')], ['upgrading', t('Update')], ['restarting', t('Restart')], ['offline', t('Offline')], ['error', t('Error')]]} />
        <div><label className="label" htmlFor="pn-version">Version</label><input id="pn-version" className="input w-28 font-mono" value={l.params.version} onChange={(e) => l.set({ version: e.target.value })} placeholder="x.y.z" /></div>
      </Filters>
      {l.query.isLoading ? <Loading /> : l.query.error ? <ErrorBox error={l.query.error} /> : d && (
        <div className={l.query.isFetching ? 'opacity-70' : ''}>
          <DataTable caption={t('Panels')} rows={d.items} columns={cols} rowKey={(p) => p.id} sort={l.sort} order={l.order} onSort={l.onSort} empty={t('No panels.')} />
          <Pagination page={d.page} perPage={d.per_page} total={d.total} onPage={(page) => l.set({ page })} />
        </div>
      )}
      <Modal open={!!upgrade} onClose={() => { up.reset(); setUpgrade(null); }} title={t('Update the panel')}>
        {upgrade && (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); up.mutate(); }}>
            <p className="text-sm text-stone-600">{t('Current version')} <code className="font-mono">{upgrade.version}</code>. {t('The update is gradual: the panel first, then the agents of its servers. Sites are not interrupted.')}</p>
            <Field label={t('Target version')} htmlFor="up-version" hint={t('Published version number, e.g. 1.9.0')}><input id="up-version" className="input w-40 font-mono" value={version} onChange={(e) => setVersion(e.target.value)} pattern="\d+\.\d+\.\d+([-.][0-9A-Za-z.]+)?" required autoFocus /></Field>
            <ErrorBox error={up.error} />
            <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={() => setUpgrade(null)}>{t('Cancel')}</button><button className="btn-primary" disabled={up.isPending || !version.trim() || version.trim() === upgrade.version}>{t('Start the update')}</button></div>
          </form>
        )}
      </Modal>
      <Modal open={!!restart} onClose={() => { rs.reset(); setRestart(null); }} title={t('Restart the panel')}>
        <p className="text-sm text-stone-600">{t('The customer\'s panel will be unavailable for a few seconds. Its sites keep running.')}</p>
        <ErrorBox error={rs.error} />
        <div className="mt-4 flex justify-end gap-2"><button className="btn-ghost" onClick={() => setRestart(null)}>{t('Cancel')}</button><button className="btn-primary" disabled={rs.isPending} onClick={() => rs.mutate()}>{t('Restart')}</button></div>
      </Modal>
    </>
  );
}
