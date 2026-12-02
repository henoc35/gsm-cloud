import { useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Download, FileSignature, Plus, Upload, XCircle } from 'lucide-react';
import { get, post, queryClient, type Licence } from '../api';
import { useCan } from '../auth';
import { CopyButton, DataTable, downloadText, ErrorBox, Field, Filters, Loading, Modal, PageHeader, Pagination, Status, useToast, When, type Column } from '../components/ui';
import { num } from '../format';
import { useList } from '../list';
import { SearchInput, Select } from './Customers';

/** Features known to gsm-pro's licence format (tools/gsm-licence.mjs DEFAULT_FEATURES). */
const FEATURES: [string, string][] = [['resellers', 'Revendeurs'], ['white-label', 'Marque blanche'], ['provisioning', 'Provisionnement']];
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
  if (typeof raw?.sign_command === 'string') return `# Sur la machine hors ligne qui détient la clé privée (jamais sur la console) :\n${raw.sign_command}`;
  const p = raw?.payload && typeof raw.payload === 'object' ? raw.payload : {};
  l = { ...l, licence_id: p.id ?? l.licence_id, licensee: p.licensee ?? l.licensee, max_servers: p.max_servers ?? l.max_servers, features: p.features ?? l.features, expires_at: p.expires_at ?? l.expires_at };
  const exp = l.expires_at ? `--expires ${l.expires_at}` : '--days 365';
  return [
    '# Sur la machine hors ligne qui détient la clé privée (jamais sur la console) :',
    'export GSM_LICENCE_KEY_PASSPHRASE   # si la clé est chiffrée',
    `node tools/gsm-licence.mjs sign --key "$KID.private.pem" --kid "$KID" \\`,
    `  --id ${sq(l.licence_id)} --licensee ${sq(l.licensee)} --edition ${l.edition || 'hebergeurs'} \\`,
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
          <h3 className="text-sm font-medium">1. Demande non signée</h3>
          <div className="flex gap-1"><CopyButton text={json} /><button type="button" className="btn-ghost btn-sm" onClick={() => downloadText(`${l.licence_id}.request.json`, json + '\n')}><Download className="h-3.5 w-3.5" aria-hidden />Télécharger</button></div>
        </div>
        <pre className="max-h-48 overflow-auto rounded-md bg-stone-900 p-3 font-mono text-xs text-stone-100" tabIndex={0} aria-label="Demande de licence au format JSON">{json}</pre>
      </div>
      <div>
        <div className="mb-1 flex items-center justify-between gap-2">
          <h3 className="text-sm font-medium">2. Signer hors ligne avec gsm-licence.mjs</h3>
          <CopyButton text={cmd} />
        </div>
        <pre className="overflow-auto rounded-md bg-stone-900 p-3 font-mono text-xs text-stone-100" tabIndex={0} aria-label="Commande de signature">{cmd}</pre>
        <p className="mt-1 text-xs text-stone-500">Remplacez <code>&lt;kid&gt;</code> / <code>$KID</code> par l'identifiant de votre clé (ex. <code>gsm-2026-1</code>). Les valeurs reprennent exactement la demande (identifiant, titulaire, serveurs, fonctions, échéance) : la console refuse un fichier qui ne correspond pas.</p>
      </div>
      <p className="text-sm text-stone-600"><b>3.</b> Téléversez ensuite le fichier signé produit : la console vérifie sa signature avec les clés publiques intégrées et sa conformité à la demande.</p>
    </div>
  );
}

function UploadDialog({ l, onClose }: { l: Licence | null; onClose: () => void }) {
  const toast = useToast();
  const file = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const m = useMutation({
    mutationFn: () => post(`/licences/${l!.id}/signed`, { licence_file: text }),
    onSuccess: () => { toast('Licence signée enregistrée'); queryClient.invalidateQueries({ queryKey: ['licences'] }); close(); },
  });
  const close = () => { setText(''); m.reset(); onClose(); };
  let parsed: { format?: string } | null = null;
  try { parsed = text ? JSON.parse(text) : null; } catch { parsed = null; }
  const looksOk = parsed?.format === 'gsm-licence-1';
  return (
    <Modal open={!!l} onClose={close} title={`Téléverser la licence signée${l ? ` — ${l.licence_id}` : ''}`}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
        <Field label="Fichier signé (.json)" htmlFor="lic-file">
          <input id="lic-file" ref={file} type="file" accept=".json,application/json" className="block w-full text-sm file:mr-3 file:rounded-md file:border file:border-stone-200 file:bg-white file:px-3 file:py-1.5 file:text-sm"
            onChange={async (e) => { const f = e.target.files?.[0]; if (f) setText(await f.text()); }} />
        </Field>
        <Field label="…ou collez son contenu" htmlFor="lic-text"><textarea id="lic-text" className="input font-mono text-xs" rows={6} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} /></Field>
        {text && !looksOk && <p className="text-sm text-amber-800" role="alert">Ce contenu ne ressemble pas à un fichier de licence signé (format « gsm-licence-1 » attendu).</p>}
        <ErrorBox error={m.error} />
        <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={close}>Annuler</button><button className="btn-primary" disabled={!looksOk || m.isPending}><Upload className="h-4 w-4" aria-hidden />Vérifier et enregistrer</button></div>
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
    <Modal open={open} onClose={close} wide title={created ? `Demande créée — ${created.licence.licence_id}` : 'Nouvelle licence hébergeur'}>
      {created ? (
        <><RequestPanel l={created.licence} raw={created.raw} /><div className="mt-4 flex justify-end"><button className="btn-primary" onClick={close}>Terminé</button></div></>
      ) : (
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
          <p className="text-sm text-stone-600 sm:col-span-2">La console prépare une <b>demande non signée</b>. La signature se fait hors ligne avec la clé privée de gsm-pro : elle ne transite jamais par la console.</p>
          <div className="sm:col-span-2"><Field label="Titulaire (raison sociale)" htmlFor="lc-licensee"><input id="lc-licensee" className="input" value={f.licensee} onChange={(e) => setF({ ...f, licensee: e.target.value })} required minLength={2} autoFocus /></Field></div>
          <Field label="Client Navirack Cloud lié (identifiant, facultatif)" htmlFor="lc-cust"><input id="lc-cust" className="input font-mono" value={f.customer_id} onChange={(e) => setF({ ...f, customer_id: e.target.value })} /></Field>
          <Field label="Serveurs maximum" htmlFor="lc-max"><input id="lc-max" type="number" min={1} className="input" value={f.max_servers} onChange={(e) => setF({ ...f, max_servers: Number(e.target.value) })} required /></Field>
          <Field label="Durée (mois)" htmlFor="lc-months"><input id="lc-months" type="number" min={1} max={60} className="input" value={f.months} onChange={(e) => setF({ ...f, months: Number(e.target.value) })} required /></Field>
          <fieldset className="sm:col-span-2"><legend className="label">Fonctions incluses</legend>
            <div className="flex flex-wrap gap-4">{FEATURES.map(([k, label]) => (
              <label key={k} className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={f.features.includes(k)} onChange={(e) => setF({ ...f, features: e.target.checked ? [...f.features, k] : f.features.filter((x) => x !== k) })} />{label} <code className="text-xs text-stone-500">{k}</code></label>
            ))}</div>
          </fieldset>
          <div className="sm:col-span-2"><ErrorBox error={m.error} /></div>
          <div className="flex justify-end gap-2 sm:col-span-2"><button type="button" className="btn-ghost" onClick={close}>Annuler</button><button className="btn-primary" disabled={m.isPending}><FileSignature className="h-4 w-4" aria-hidden />Créer la demande</button></div>
        </form>
      )}
    </Modal>
  );
}

function DetailDialog({ l, onClose }: { l: Licence | null; onClose: () => void }) {
  const q = useQuery({ queryKey: ['licence', l?.id], queryFn: () => get<any>(`/licences/${l!.id}`), enabled: !!l });
  const full: Licence | null = q.data ? (q.data.licence ?? q.data) : l;
  return (
    <Modal open={!!l} onClose={onClose} wide title={l ? `Demande ${l.licence_id}` : ''}>
      {q.isLoading ? <Loading /> : full && <RequestPanel l={full} raw={q.data?.request ?? full.request} />}
    </Modal>
  );
}

function RevokeDialog({ l, onClose }: { l: Licence | null; onClose: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const m = useMutation({ mutationFn: () => post(`/licences/${l!.id}/revoke`, { reason }), onSuccess: () => { toast('Licence révoquée'); queryClient.invalidateQueries({ queryKey: ['licences'] }); setReason(''); onClose(); } });
  return (
    <Modal open={!!l} onClose={() => { m.reset(); onClose(); }} title={`Révoquer la licence ${l?.licence_id ?? ''}`}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
        <p className="text-sm text-stone-600">Les panneaux de <b>{l?.licensee}</b> perdront les fonctions sous licence à leur prochaine vérification. Les sites hébergés ne sont pas arrêtés.</p>
        <Field label="Motif" htmlFor="rv-reason"><textarea id="rv-reason" className="input" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} /></Field>
        <ErrorBox error={m.error} />
        <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={onClose}>Annuler</button><button className="btn-danger" disabled={m.isPending || reason.trim().length < 3}>Révoquer</button></div>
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
    { key: 'id', header: 'Licence', sort: 'licence_id', cell: (x) => <span className="block"><span className="block font-mono text-xs font-medium">{x.licence_id}</span><span className="block max-w-[14rem] truncate text-sm">{x.licensee}</span></span> },
    { key: 'status', header: 'Statut', sort: 'status', cell: (x) => isUnsigned(x) ? <Status value="unsigned" /> : <Status value={x.status} label={x.status === 'active' ? 'Active' : undefined} /> },
    { key: 'usage', header: 'Serveurs', align: 'right', cell: (x) => (
      <span className={`tabular ${x.servers_reported != null && x.servers_reported > x.max_servers ? 'font-semibold text-red-700' : ''}`}>{x.servers_reported ?? '—'} / {x.max_servers}
        {x.servers_reported != null && x.servers_reported > x.max_servers && <span className="sr-only"> (dépassement)</span>}</span>
    ) },
    { key: 'features', header: 'Fonctions', cell: (x) => <span className="flex flex-wrap gap-1">{x.features.map((f) => <code key={f} className="rounded bg-stone-100 px-1 text-[11px]">{f}</code>)}</span>, hideBelow: 'lg' },
    { key: 'issued', header: 'Émise', cell: (x) => <When iso={x.issued_at} date />, hideBelow: 'md' },
    { key: 'expires', header: 'Expire', sort: 'expires_at', cell: (x) => <span className={soon(x.expires_at) ? 'font-medium text-amber-800' : ''}><When iso={x.expires_at} date />{soon(x.expires_at) && <span className="block text-xs">bientôt</span>}</span> },
    { key: 'actions', header: <span className="sr-only">Actions</span>, align: 'right', cell: (x) => (
      <span className="inline-flex flex-wrap justify-end gap-1">
        {isUnsigned(x) ? <>
          {can('licence.manage') && <button className="btn-ghost btn-sm" onClick={() => setDetail(x)}>Demande</button>}
          {can('licence.manage') && <button className="btn-primary btn-sm" onClick={() => setUpload(x)}><Upload className="h-3.5 w-3.5" aria-hidden />Fichier signé</button>}
        </> : can('licence.manage') && <a className="btn-ghost btn-sm" href={`/api/licences/${x.id}/file`} download><Download className="h-3.5 w-3.5" aria-hidden />Télécharger</a>}
        {can('licence.manage') && x.status !== 'revoked' && <button className="btn-ghost btn-sm text-red-700" onClick={() => setRevoke(x)}><XCircle className="h-3.5 w-3.5" aria-hidden />Révoquer</button>}
      </span>
    ) },
  ];
  const d = l.query.data;
  return (
    <>
      <PageHeader title="Licences hébergeurs" subtitle="Édition Hébergeurs — licences signées hors ligne (Ed25519)"
        actions={can('licence.manage') && <button className="btn-primary" onClick={() => setCreate(true)}><Plus className="h-4 w-4" aria-hidden />Nouvelle licence</button>} />
      <Filters>
        <SearchInput label="Rechercher" placeholder="Titulaire, identifiant" value={l.params.q} onChange={(q) => l.set({ q })} />
        <Select id="lc-status" label="Statut" value={l.params.status} onChange={(status) => l.set({ status })} options={[['pending', 'À signer'], ['active', 'Active'], ['expired', 'Expirée'], ['revoked', 'Révoquée']]} />
      </Filters>
      {l.query.isLoading ? <Loading /> : l.query.error ? <ErrorBox error={l.query.error} /> : d && (
        <div className={l.query.isFetching ? 'opacity-70' : ''}>
          <DataTable caption="Licences" rows={d.items} columns={cols} rowKey={(x) => x.id} sort={l.sort} order={l.order} onSort={l.onSort} empty="Aucune licence." />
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
