import { useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Download, FileSignature, Plus, Upload, XCircle } from 'lucide-react';
import { get, post, queryClient, type Licence } from '../api';
import { useCan } from '../auth';
import { CopyButton, DataTable, downloadText, ErrorBox, Field, Filters, Loading, Modal, PageHeader, Pagination, Status, useToast, When, type Column } from '../components/ui';
import { num } from '../format';
import { useList } from '../list';
import { SearchInput, Select } from './Customers';
import { t } from '../i18n';

/** Features known to gsm-pro's licence format (tools/gsm-licence.mjs DEFAULT_FEATURES). */
const FEATURES: [string, string][] = [['resellers', t('Resellers')], ['white-label', t('White label')], ['provisioning', t('Provisioning')]];
/** Status "pending" = request created, signed file not uploaded yet (`has_file: false`). */
export const isUnsigned = (l: Licence) => l.status === 'pending';

const sq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/** The unsigned request, as stored by the API or rebuilt from the licence fields. */
function requestOf(l: Licence, raw?: unknown) {
  return raw ?? l.request ?? {
    id: l.licence_id, licensee: l.licensee, edition: l.edition, max_servers: l.max_servers, features: l.features, issued_at: l.issued_at, expires_at: l.expires_at,
  };
}

/**
 * Offline signing command for gsm-pro's tools/gsm-licence.mjs (it signs from flags, not from the request file; the
 * private key never leaves the offline machine). The API's own `request.sign_command` wins when present.
 */
export function signCommand(l: Licence, raw?: any) {
  if (typeof raw?.sign_command === 'string') return t('# On the offline machine that holds the private key (never on the console):\n{sign_command}', { sign_command: raw.sign_command });
  const p = raw?.payload && typeof raw.payload === 'object' ? raw.payload : {};
  l = { ...l, licence_id: p.id ?? l.licence_id, licensee: p.licensee ?? l.licensee, max_servers: p.max_servers ?? l.max_servers, features: p.features ?? l.features, expires_at: p.expires_at ?? l.expires_at };
  const exp = l.expires_at ? `--expires ${l.expires_at}` : '--days 365';
  return [
    t('# On the offline machine that holds the private key (never on the console):'),
    t('export GSM_LICENCE_KEY_PASSPHRASE   # if the key is encrypted'),
    `node tools/gsm-licence.mjs sign --key "$KID.private.pem" --kid "$KID" \\`,
    `  --id ${sq(l.licence_id)} --licensee ${sq(l.licensee)} --edition ${l.edition || 'hosting'} \\`,
    `  --max-servers ${l.max_servers} ${exp} --features ${sq(l.features.join(','))} \\`,
    `  --out ${sq(`${l.licence_id}.licence.json`)}`,
  ].join('\n');
}

function RequestPanel({ l, raw }: { l: Licence; raw?: unknown }) {
  const json = JSON.stringify(requestOf(l, raw), null, 2);
  const cmd = signCommand(l, requestOf(l, raw));
  return (
    <div className="space-y-3">
      <div>
        <div className="mb-1 flex items-center justify-between gap-2">
          <h3 className="text-sm font-medium">{t('1. Unsigned request')}</h3>
          <div className="flex gap-1"><CopyButton text={json} /><button type="button" className="btn-ghost btn-sm" onClick={() => downloadText(`${l.licence_id}.request.json`, json + '\n')}><Download className="h-3.5 w-3.5" aria-hidden />{t('Download')}</button></div>
        </div>
        <pre className="max-h-48 overflow-auto rounded-md bg-code p-3 font-mono text-xs text-code-ink" tabIndex={0} aria-label={t('Licence request in JSON format')}>{json}</pre>
      </div>
      <div>
        <div className="mb-1 flex items-center justify-between gap-2">
          <h3 className="text-sm font-medium">{t('2. Sign offline with gsm-licence.mjs')}</h3>
          <CopyButton text={cmd} />
        </div>
        <pre className="overflow-auto rounded-md bg-code p-3 font-mono text-xs text-code-ink" tabIndex={0} aria-label={t('Signing command')}>{cmd}</pre>
        <p className="mt-1 text-xs text-stone-500">{t('Replace')} <code>&lt;kid&gt;</code> / <code>$KID</code> {t('with your key id (e.g.')} <code>gsm-2026-1</code>{t('). The values repeat the request exactly (id, licensee, servers, features, expiry): the console rejects a file that does not match.')}</p>
      </div>
      <p className="text-sm text-stone-600"><b>3.</b>{' '}{t('Then upload the signed file produced: the console checks its signature with the built-in public keys and that it matches the request.')}</p>
    </div>
  );
}

function UploadDialog({ l, onClose }: { l: Licence | null; onClose: () => void }) {
  const toast = useToast();
  const file = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const m = useMutation({
    mutationFn: () => post(`/licences/${l!.id}/signed`, { licence_file: text }),
    onSuccess: () => { toast(t('Signed licence saved')); queryClient.invalidateQueries({ queryKey: ['licences'] }); close(); },
  });
  const close = () => { setText(''); m.reset(); onClose(); };
  let parsed: { format?: string } | null = null;
  try { parsed = text ? JSON.parse(text) : null; } catch { parsed = null; }
  const looksOk = parsed?.format === 'gsm-licence-1';
  return (
    <Modal open={!!l} onClose={close} title={l ? t('Upload the signed licence: {id}', { id: l.licence_id }) : t('Upload the signed licence')}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
        <Field label={t('Signed file (.json)')} htmlFor="lic-file">
          <input id="lic-file" ref={file} type="file" accept=".json,application/json" className="block w-full text-sm file:mr-3 file:rounded-md file:border file:border-stone-200 file:bg-surface file:px-3 file:py-1.5 file:text-sm"
            onChange={async (e) => { const f = e.target.files?.[0]; if (f) setText(await f.text()); }} />
        </Field>
        <Field label={t('…or paste its content')} htmlFor="lic-text"><textarea id="lic-text" className="input font-mono text-xs" rows={6} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} /></Field>
        {text && !looksOk && <p className="text-sm text-amber-800" role="alert">{t('This content does not look like a signed licence file ("gsm-licence-1" format expected).')}</p>}
        <ErrorBox error={m.error} />
        <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={close}>{t('Cancel')}</button><button className="btn-primary" disabled={!looksOk || m.isPending}><Upload className="h-4 w-4" aria-hidden />{t('Check and save')}</button></div>
      </form>
    </Modal>
  );
}

function CreateDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [f, setF] = useState({ licensee: '', customer_id: '', max_servers: 3, months: 12, features: FEATURES.map(([k]) => k) });
  const [created, setCreated] = useState<{ licence: Licence; raw?: unknown } | null>(null);
  const m = useMutation({
    mutationFn: () => post<any>('/licences', { licensee: f.licensee.trim(), customer_id: f.customer_id.trim() ? (Number.isFinite(Number(f.customer_id)) ? Number(f.customer_id) : f.customer_id.trim()) : undefined, max_servers: f.max_servers, features: f.features, months: f.months }),
    onSuccess: (r) => {
      // Accept `{licence, request}` or the licence itself (with an optional `request` field).
      const licence: Licence = r?.licence ?? r;
      setCreated({ licence, raw: r?.request ?? licence.request });
      queryClient.invalidateQueries({ queryKey: ['licences'] });
    },
  });
  const close = () => { setCreated(null); m.reset(); setF({ licensee: '', customer_id: '', max_servers: 3, months: 12, features: FEATURES.map(([k]) => k) }); onClose(); };
  return (
    <Modal open={open} onClose={close} wide title={created ? t('Request created: {licence_id}', { licence_id: created.licence.licence_id }) : t('New hosting provider licence')}>
      {created ? (
        <><RequestPanel l={created.licence} raw={created.raw} /><div className="mt-4 flex justify-end"><button className="btn-primary" onClick={close}>{t('Done')}</button></div></>
      ) : (
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
          <p className="text-sm text-stone-600 sm:col-span-2">{t('The console prepares an')}{' '}<b>{t('unsigned request')}</b>{t('. Signing happens offline with the gsm-pro private key: it never goes through the console.')}</p>
          <div className="sm:col-span-2"><Field label={t('Licensee (company name)')} htmlFor="lc-licensee"><input id="lc-licensee" className="input" value={f.licensee} onChange={(e) => setF({ ...f, licensee: e.target.value })} required minLength={2} autoFocus /></Field></div>
          <Field label={t('Linked Navirack Cloud customer (id, optional)')} htmlFor="lc-cust"><input id="lc-cust" className="input font-mono" value={f.customer_id} onChange={(e) => setF({ ...f, customer_id: e.target.value })} /></Field>
          <Field label={t('Maximum servers')} htmlFor="lc-max"><input id="lc-max" type="number" min={1} className="input" value={f.max_servers} onChange={(e) => setF({ ...f, max_servers: Number(e.target.value) })} required /></Field>
          <Field label={t('Duration (months)')} htmlFor="lc-months"><input id="lc-months" type="number" min={1} max={60} className="input" value={f.months} onChange={(e) => setF({ ...f, months: Number(e.target.value) })} required /></Field>
          <fieldset className="sm:col-span-2"><legend className="label">{t('Included features')}</legend>
            <div className="flex flex-wrap gap-4">{FEATURES.map(([k, label]) => (
              <label key={k} className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={f.features.includes(k)} onChange={(e) => setF({ ...f, features: e.target.checked ? [...f.features, k] : f.features.filter((x) => x !== k) })} />{label} <code className="text-xs text-stone-500">{k}</code></label>
            ))}</div>
          </fieldset>
          <div className="sm:col-span-2"><ErrorBox error={m.error} /></div>
          <div className="flex justify-end gap-2 sm:col-span-2"><button type="button" className="btn-ghost" onClick={close}>{t('Cancel')}</button><button className="btn-primary" disabled={m.isPending}><FileSignature className="h-4 w-4" aria-hidden />{t('Create the request')}</button></div>
        </form>
      )}
    </Modal>
  );
}

function DetailDialog({ l, onClose }: { l: Licence | null; onClose: () => void }) {
  const q = useQuery({ queryKey: ['licence', l?.id], queryFn: () => get<any>(`/licences/${l!.id}`), enabled: !!l });
  const full: Licence | null = q.data ? (q.data.licence ?? q.data) : l;
  return (
    <Modal open={!!l} onClose={onClose} wide title={l ? t('Request {id}', { id: l.licence_id }) : ''}>
      {q.isLoading ? <Loading /> : full && <RequestPanel l={full} raw={q.data?.request ?? full.request} />}
    </Modal>
  );
}

function RevokeDialog({ l, onClose }: { l: Licence | null; onClose: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const m = useMutation({ mutationFn: () => post(`/licences/${l!.id}/revoke`, { reason }), onSuccess: () => { toast(t('Licence revoked')); queryClient.invalidateQueries({ queryKey: ['licences'] }); setReason(''); onClose(); } });
  return (
    <Modal open={!!l} onClose={() => { m.reset(); onClose(); }} title={t('Revoke licence {value}', { value: l?.licence_id ?? '' })}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
        <p className="text-sm text-stone-600">{t('The panels of')}{' '}<b>{l?.licensee}</b>{' '}{t('will lose the licensed features at their next check. Hosted sites are not stopped.')}</p>
        <Field label={t('Reason')} htmlFor="rv-reason"><textarea id="rv-reason" className="input" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} /></Field>
        <ErrorBox error={m.error} />
        <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={onClose}>{t('Cancel')}</button><button className="btn-danger" disabled={m.isPending || reason.trim().length < 3}>{t('Revoke')}</button></div>
      </form>
    </Modal>
  );
}

export function LicencesPage() {
  const can = useCan();
  const l = useList<Licence>('licences', '/licences', { filters: ['status'], sort: 'expires_at', order: 'asc' });
  const [create, setCreate] = useState(false);
  const [upload, setUpload] = useState<Licence | null>(null);
  const [detail, setDetail] = useState<Licence | null>(null);
  const [revoke, setRevoke] = useState<Licence | null>(null);
  const soon = (iso: string | null) => !!iso && Date.parse(iso) - Date.now() < 30 * 86400_000 && Date.parse(iso) > Date.now();
  const cols: Column<Licence>[] = [
    { key: 'id', header: t('Licence'), sort: 'licence_id', cell: (x) => <span className="block"><span className="block font-mono text-xs font-medium">{x.licence_id}</span><span className="block max-w-[14rem] truncate text-sm">{x.licensee}</span></span> },
    { key: 'status', header: t('Status'), sort: 'status', cell: (x) => isUnsigned(x) ? <Status value="unsigned" /> : <Status value={x.status} label={x.status === 'active' ? 'Active' : undefined} /> },
    { key: 'usage', header: t('Servers'), align: 'right', cell: (x) => (
      <span className={`tabular ${x.servers_reported != null && x.servers_reported > x.max_servers ? 'font-semibold text-red-700' : ''}`}>{x.servers_reported ?? '—'} / {x.max_servers}
        {x.servers_reported != null && x.servers_reported > x.max_servers && <span className="sr-only">{' '}{t('(overrun)')}</span>}</span>
    ) },
    { key: 'features', header: t('Features'), cell: (x) => <span className="flex flex-wrap gap-1">{x.features.map((f) => <code key={f} className="rounded bg-stone-100 px-1 text-[11px]">{f}</code>)}</span>, hideBelow: 'lg' },
    { key: 'issued', header: t('Issued'), cell: (x) => <When iso={x.issued_at} date />, hideBelow: 'md' },
    { key: 'expires', header: t('Expires'), sort: 'expires_at', cell: (x) => <span className={soon(x.expires_at) ? 'font-medium text-amber-800' : ''}><When iso={x.expires_at} date />{soon(x.expires_at) && <span className="block text-xs">{t('soon')}</span>}</span> },
    { key: 'actions', header: <span className="sr-only">{t('Actions')}</span>, align: 'right', cell: (x) => (
      <span className="inline-flex flex-wrap justify-end gap-1">
        {isUnsigned(x) ? <>
          {can('licence.manage') && <button className="btn-ghost btn-sm" onClick={() => setDetail(x)}>{t('Request')}</button>}
          {can('licence.manage') && <button className="btn-primary btn-sm" onClick={() => setUpload(x)}><Upload className="h-3.5 w-3.5" aria-hidden />{t('Signed file')}</button>}
        </> : can('licence.manage') && <a className="btn-ghost btn-sm" href={`/api/licences/${x.id}/file`} download><Download className="h-3.5 w-3.5" aria-hidden />{t('Download')}</a>}
        {can('licence.manage') && x.status !== 'revoked' && <button className="btn-ghost btn-sm text-red-700" onClick={() => setRevoke(x)}><XCircle className="h-3.5 w-3.5" aria-hidden />{t('Revoke')}</button>}
      </span>
    ) },
  ];
  const d = l.query.data;
  return (
    <>
      <PageHeader title={t('Hosting provider licences')} subtitle={t('Hosting provider edition: licences signed offline (Ed25519)')}
        actions={can('licence.manage') && <button className="btn-primary" onClick={() => setCreate(true)}><Plus className="h-4 w-4" aria-hidden />{t('New licence')}</button>} />
      <Filters>
        <SearchInput label={t('Search')} placeholder={t('Licensee, id')} value={l.params.q} onChange={(q) => l.set({ q })} />
        <Select id="lc-status" label={t('Status')} value={l.params.status} onChange={(status) => l.set({ status })} options={[['pending', t('To sign')], ['active', 'Active'], ['expired', t('Expired')], ['revoked', t('Revoked')]]} />
      </Filters>
      {l.query.isLoading ? <Loading /> : l.query.error ? <ErrorBox error={l.query.error} /> : d && (
        <div className={l.query.isFetching ? 'opacity-70' : ''}>
          <DataTable caption={t('Licences')} rows={d.items} columns={cols} rowKey={(x) => x.id} sort={l.sort} order={l.order} onSort={l.onSort} empty={t('No licences.')} />
          <Pagination page={d.page} perPage={d.per_page} total={d.total} onPage={(page) => l.set({ page })} />
          <p className="mt-2 text-xs text-stone-500">{num(d.items.filter(isUnsigned).length)} demande(s) en attente de signature sur cette page.</p>
        </div>
      )}
      <CreateDialog open={create} onClose={() => setCreate(false)} />
      <UploadDialog l={upload} onClose={() => setUpload(null)} />
      <DetailDialog l={detail} onClose={() => setDetail(null)} />
      <RevokeDialog l={revoke} onClose={() => setRevoke(null)} />
    </>
  );
}
