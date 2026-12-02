import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, Ban, ExternalLink, LogIn, Pencil, PlayCircle, Plus, Trash2, Wallet, XOctagon } from 'lucide-react';
import { ApiError, del, get, patch, post, queryClient, type CustomerDetail, type Note, type Payment, type Proration, type Subscription } from '../api';
import { useCan } from '../auth';
import { invoiceColumns, paymentColumns, PROVIDER, RefundDialog, serverColumns } from '../components/billing';
import { DataTable, Dl, Empty, ErrorBox, Field, Modal, Money, PageHeader, Q, SectionCard, Status, TabBar, useToast, useTyped, When } from '../components/ui';
import { COUNTRY, decimalsFor, fmtDate, money, parseMoney } from '../format';
import { usePlans } from './Customers';

const TABS = ['apercu', 'abonnement', 'serveurs', 'factures', 'paiements', 'notes', 'activite'] as const;
type Tab = (typeof TABS)[number];

const refresh = (id: string) => {
  queryClient.invalidateQueries({ queryKey: ['customer', id] });
  queryClient.invalidateQueries({ queryKey: ['customers'] });
};

export function CustomerPage() {
  const { id = '', tab: rawTab } = useParams();
  const tab: Tab = (TABS as readonly string[]).includes(rawTab ?? '') ? (rawTab as Tab) : 'apercu';
  const q = useQuery({ queryKey: ['customer', id], queryFn: () => get<CustomerDetail>(`/customers/${id}`) });
  return (
    <>
      <Link to="/clients" className="mb-2 inline-flex items-center gap-1 text-xs text-stone-500 hover:text-stone-800"><ArrowLeft className="h-3.5 w-3.5" aria-hidden />Clients</Link>
      <Q q={q}>{(c) => <CustomerView c={c} tab={tab} />}</Q>
    </>
  );
}

type Dialog = null | 'suspend' | 'unsuspend' | 'close' | 'impersonate' | 'credit' | 'edit' | 'plan' | 'cancel';

function CustomerView({ c, tab }: { c: CustomerDetail; tab: Tab }) {
  const can = useCan();
  const [dialog, setDialog] = useState<Dialog>(null);
  const close = () => setDialog(null);
  const id = String(c.id);
  const base = `/clients/${id}`;
  return (
    <>
      <PageHeader
        title={<span className="flex flex-wrap items-center gap-2">{c.company || c.name}<Status value={c.status} /></span>}
        subtitle={<>{c.email}{c.company && c.name ? ` · ${c.name}` : ''} · client depuis le {fmtDate(c.created_at)}</>}
        actions={<>
          {can('customer.impersonate') && c.status !== 'closed' && <button className="btn-ghost" onClick={() => setDialog('impersonate')}><LogIn className="h-4 w-4" aria-hidden />Se connecter en tant que</button>}
          {can('customer.credit') && c.status !== 'closed' && <button className="btn-ghost" onClick={() => setDialog('credit')}><Wallet className="h-4 w-4" aria-hidden />Ajouter un avoir</button>}
          {can('customer.suspend') && c.status !== 'closed' && (c.status === 'suspended'
            ? <button className="btn-ghost" onClick={() => setDialog('unsuspend')}><PlayCircle className="h-4 w-4" aria-hidden />Réactiver</button>
            : <button className="btn-danger" onClick={() => setDialog('suspend')}><Ban className="h-4 w-4" aria-hidden />Suspendre</button>)}
          {can('customer.close') && c.status !== 'closed' && <button className="btn-danger" onClick={() => setDialog('close')}><XOctagon className="h-4 w-4" aria-hidden />Fermer le compte</button>}
        </>}
      />
      {c.status === 'suspended' && (
        <div className="mb-4 flex gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-900" role="status">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <p><b>Compte suspendu{c.suspend_reason ? ` — ${c.suspend_reason}` : ''}.</b> Le panneau du client est en lecture seule (aucune modification, aucun nouveau déploiement), mais <b>ses sites continuent de fonctionner</b> et restent accessibles à leurs visiteurs.</p>
        </div>
      )}
      {c.status === 'closed' && (
        <div className="mb-4 rounded-md border border-stone-300 bg-stone-100 p-3 text-sm text-stone-700" role="status">Compte fermé{c.closed_at ? ` le ${fmtDate(c.closed_at)}` : ''}. Les données seront purgées {c.purge_after ? `le ${fmtDate(c.purge_after)}` : "à l'issue du délai choisi lors de la fermeture"}.</div>
      )}
      <TabBar base={base} current={tab} tabs={[
        ['apercu', 'Aperçu'], ['abonnement', 'Abonnement'], ['serveurs', 'Serveurs', c.servers.length], ['factures', 'Factures', c.invoices.length],
        ['paiements', 'Paiements', c.payments.length], ['notes', 'Notes', c.notes.length], ['activite', 'Activité'],
      ]} />
      {tab === 'apercu' && <Overview c={c} onEdit={() => setDialog('edit')} />}
      {tab === 'abonnement' && <SubscriptionTab c={c} onPlan={() => setDialog('plan')} onCancel={() => setDialog('cancel')} />}
      {tab === 'serveurs' && <DataTable caption="Serveurs du client" rows={c.servers} columns={serverColumns(false)} rowKey={(s) => s.id} empty="Aucun serveur." />}
      {tab === 'factures' && <DataTable caption="Dernières factures" rows={c.invoices} columns={invoiceColumns(false)} rowKey={(i) => i.id} href={(i) => `/factures/${i.id}`} empty="Aucune facture." />}
      {tab === 'paiements' && <PaymentsTab c={c} />}
      {tab === 'notes' && <NotesTab c={c} />}
      {tab === 'activite' && <ActivityTab c={c} />}

      <SuspendDialog c={c} open={dialog === 'suspend' || dialog === 'unsuspend'} un={dialog === 'unsuspend'} onClose={close} />
      <CloseDialog c={c} open={dialog === 'close'} onClose={close} />
      <ImpersonateDialog c={c} open={dialog === 'impersonate'} onClose={close} />
      <CreditDialog c={c} open={dialog === 'credit'} onClose={close} />
      <EditDialog c={c} open={dialog === 'edit'} onClose={close} />
      {c.subscription && <ChangePlanDialog sub={c.subscription} open={dialog === 'plan'} onClose={close} customerId={id} />}
      {c.subscription && <CancelDialog sub={c.subscription} open={dialog === 'cancel'} onClose={close} customerId={id} />}
    </>
  );
}

function Overview({ c, onEdit }: { c: CustomerDetail; onEdit: () => void }) {
  const can = useCan();
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <SectionCard title="Identité" className="lg:col-span-2" actions={can('customer.edit') && c.status !== 'closed' ? <button className="btn-ghost btn-sm" onClick={onEdit}><Pencil className="h-3.5 w-3.5" aria-hidden />Modifier</button> : undefined}>
        <Dl rows={[
          ['Nom', c.name], ['Société', c.company || '—'], ['E-mail', <a className="text-brand-700 hover:underline" href={`mailto:${c.email}`}>{c.email}</a>],
          ['Téléphone', c.phone || '—'], ['Pays', COUNTRY(c.country)], ['Identifiant', <code className="font-mono text-xs">{c.id}</code>],
          ['Inscription', <When iso={c.created_at} />], ['Dernière connexion', <When iso={c.last_login_at} />],
          ['2FA du client', c.mfa_enabled ? 'Activée' : 'Non activée'],
        ]} />
      </SectionCard>
      <SectionCard title="Compte">
        <Dl rows={[
          ['Statut', <Status value={c.status} />], ['Forfait', c.plan?.name ?? 'Aucun'], ['MRR', <Money cents={c.mrr_cents} currency={c.currency} className="font-semibold" />],
          ['Avoir disponible', c.credit_balance?.some((b) => b.cents)
            ? <span className="flex flex-col">{c.credit_balance.filter((b) => b.cents).map((b) => <Money key={b.currency} cents={b.cents} currency={b.currency} />)}</span>
            : <Money cents={c.credit_balance_cents ?? 0} currency={c.currency} />] as [string, ReactNode],
          ['Panneau', c.panels?.length ? <span className="flex flex-col gap-0.5">{c.panels.map((p) => (
            <span key={p.id} className="flex flex-wrap items-center gap-1.5"><a href={p.url} target="_blank" rel="noopener noreferrer" className="truncate font-mono text-xs text-brand-700 hover:underline">{p.url.replace(/^https?:\/\//, '')}</a><Status value={p.status} /><code className="text-xs text-stone-500">{p.version}</code></span>
          ))}</span> : 'Aucun'],
          ['Serveurs', String(c.servers_count)], ['Notes internes', String(c.notes_count)],
          ['Étiquettes', c.tags.length ? <span className="flex flex-wrap gap-1">{c.tags.map((t) => <span key={t} className="rounded bg-stone-100 px-1.5 text-xs text-stone-700">{t}</span>)}</span> : '—'],
        ]} />
      </SectionCard>
    </div>
  );
}

function SubscriptionTab({ c, onPlan, onCancel }: { c: CustomerDetail; onPlan: () => void; onCancel: () => void }) {
  const can = useCan();
  const toast = useToast();
  const s = c.subscription;
  const resume = useMutation({ mutationFn: () => post(`/subscriptions/${s!.id}/resume`), onSuccess: () => { toast('Abonnement repris'); refresh(String(c.id)); queryClient.invalidateQueries({ queryKey: ['subscriptions'] }); } });
  if (!s) return <Empty>Aucun abonnement.</Empty>;
  const manage = can('subscription.manage') && c.status !== 'closed';
  const ended = s.status === 'canceled';
  return (
    <SectionCard title={<span className="flex items-center gap-2">{s.plan.name}<Status value={s.status} /></span>} actions={manage && <>
      {!ended && <button className="btn-ghost btn-sm" onClick={onPlan}>Changer de forfait</button>}
      {(s.cancel_at_period_end || ended) ? <button className="btn-ghost btn-sm" onClick={() => resume.mutate()} disabled={resume.isPending}>Reprendre l'abonnement</button>
        : <button className="btn-danger btn-sm" onClick={onCancel}>Résilier</button>}
    </>}>
      {s.cancel_at_period_end && <p className="mb-3 rounded-md bg-amber-50 p-2.5 text-sm text-amber-900" role="status">Résiliation programmée : l'abonnement prendra fin le <b>{fmtDate(s.current_period_end)}</b>.</p>}
      <Dl rows={[
        ['Montant', <><Money cents={s.amount_cents} currency={s.currency} className="font-semibold" /> / {s.plan.interval === 'year' ? 'an' : 'mois'}</>],
        ['Serveurs facturés', `${s.servers_billed} (dont ${s.plan.included_servers} inclus, puis ${money(s.plan.extra_server_cents, s.plan.currency)} par serveur)`],
        ['Période en cours', <><When iso={s.current_period_start} date /> → <When iso={s.current_period_end} date /></>],
        ['Prestataire', <>{PROVIDER[s.provider] ?? s.provider}{s.provider_ref && <code className="ml-2 font-mono text-xs text-stone-500">{s.provider_ref}</code>}</>],
        ['Identifiant', <code className="font-mono text-xs">{s.id}</code>],
      ]} />
      <ErrorBox error={resume.error} />
    </SectionCard>
  );
}

function PaymentsTab({ c }: { c: CustomerDetail }) {
  const can = useCan();
  const [refund, setRefund] = useState<Payment | null>(null);
  return (
    <>
      <DataTable caption="Derniers paiements" rows={c.payments} columns={paymentColumns(false, can('payment.refund') ? setRefund : undefined)} rowKey={(p) => p.id} empty="Aucun paiement." />
      <RefundDialog payment={refund} onClose={() => setRefund(null)} />
    </>
  );
}

const authorName = (a: Note['author'] | null | undefined) => a?.name || 'Équipe';

function NotesTab({ c }: { c: CustomerDetail }) {
  const can = useCan();
  const toast = useToast();
  const [body, setBody] = useState('');
  const id = String(c.id);
  const add = useMutation({ mutationFn: () => post(`/customers/${id}/notes`, { body }), onSuccess: () => { setBody(''); toast('Note ajoutée'); refresh(id); } });
  const remove = useMutation({ mutationFn: (noteId: string | number) => del(`/customers/${id}/notes/${noteId}`), onSuccess: () => { toast('Note supprimée'); refresh(id); } });
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="space-y-2 lg:col-span-2">
        {c.notes.length ? c.notes.map((n) => (
          <article key={n.id} className="card p-3">
            <header className="mb-1 flex items-center justify-between gap-2 text-xs text-stone-500">
              <span><b className="text-stone-700">{authorName(n.author)}</b> · <When iso={n.created_at} /></span>
              {can('customer.notes') && <button className="rounded p-1 text-stone-400 hover:bg-red-50 hover:text-red-700" aria-label="Supprimer la note" onClick={() => { if (confirm('Supprimer cette note ?')) remove.mutate(n.id); }}><Trash2 className="h-3.5 w-3.5" /></button>}
            </header>
            <p className="text-sm whitespace-pre-wrap">{n.body}</p>
          </article>
        )) : <Empty>Aucune note interne.</Empty>}
        <ErrorBox error={remove.error} />
      </div>
      {can('customer.notes') && (
        <form className="card space-y-2 self-start p-3" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
          <Field label="Nouvelle note interne" htmlFor="note-body" hint="Visible uniquement par l'équipe Navirack Cloud."><textarea id="note-body" className="input" rows={4} value={body} onChange={(e) => setBody(e.target.value)} required /></Field>
          <ErrorBox error={add.error} />
          <button className="btn-primary" disabled={add.isPending || !body.trim()}><Plus className="h-4 w-4" aria-hidden />Ajouter</button>
        </form>
      )}
    </div>
  );
}

function ActivityTab({ c }: { c: CustomerDetail }) {
  if (!c.events.length) return <Empty>Aucune activité récente.</Empty>;
  return (
    <ol className="card divide-y divide-stone-100" aria-label="50 derniers événements">
      {c.events.map((e, i) => (
        <li key={e.id ?? i} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-3 py-2 text-sm">
          <span className="w-32 shrink-0 text-xs text-stone-500"><When iso={e.created_at} /></span>
          <code className="rounded bg-stone-100 px-1.5 text-xs text-stone-700">{e.type}</code>
          <span className="min-w-0 flex-1 whitespace-normal">{e.message}</span>
          {e.visible_to_customer && <span className="rounded bg-sky-50 px-1.5 text-[11px] text-sky-800 ring-1 ring-sky-200 ring-inset">visible par le client</span>}
        </li>
      ))}
    </ol>
  );
}

// ---------- dialogs ----------
function useAction(id: string, path: string, done: string, onClose: () => void, after?: (r: any) => void) {
  const toast = useToast();
  return useMutation({
    mutationFn: (body: unknown) => post(`/customers/${id}/${path}`, body),
    onSuccess: (r) => { if (done) toast(done); refresh(id); if (after) after(r); else onClose(); },
  });
}

function SuspendDialog({ c, open, un, onClose }: { c: CustomerDetail; open: boolean; un: boolean; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const id = String(c.id);
  const m = useAction(id, un ? 'unsuspend' : 'suspend', un ? 'Compte réactivé' : 'Compte suspendu', () => { setReason(''); onClose(); });
  return (
    <Modal open={open} onClose={() => { m.reset(); onClose(); }} title={un ? 'Réactiver le compte' : 'Suspendre le compte'}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); m.mutate(un ? {} : { reason }); }}>
        {un ? <p className="text-sm text-stone-600">Le client retrouve l'usage complet de son panneau.</p> : (
          <>
            <div className="rounded-md border border-sky-200 bg-sky-50 p-2.5 text-sm text-sky-900">
              Le panneau de <b>{c.company || c.name}</b> passe en <b>lecture seule</b>. <b>Les sites continuent de fonctionner</b> : rien n'est arrêté ni supprimé. Le client voit le motif.
            </div>
            <Field label="Motif (visible par le client et journalisé)" htmlFor="susp-reason"><textarea id="susp-reason" className="input" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} /></Field>
          </>
        )}
        <ErrorBox error={m.error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Annuler</button>
          <button className={un ? 'btn-primary' : 'btn-danger'} disabled={m.isPending || (!un && reason.trim().length < 3)}>{un ? 'Réactiver' : 'Suspendre'}</button>
        </div>
      </form>
    </Modal>
  );
}

function CloseDialog({ c, open, onClose }: { c: CustomerDetail; open: boolean; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const [days, setDays] = useState(30);
  const t = useTyped(c.email);
  const m = useAction(String(c.id), 'close', 'Compte fermé', onClose);
  return (
    <Modal open={open} onClose={() => { m.reset(); t.setTyped(''); onClose(); }} title="Fermer définitivement le compte">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); m.mutate({ reason, purge_after_days: days, confirm: t.typed.trim() }); }}>
        <p className="rounded-md border border-red-200 bg-red-50 p-2.5 text-sm text-red-900">L'abonnement est arrêté, l'accès au panneau est retiré et toutes les données (sites, sauvegardes, serveurs gérés) sont <b>purgées</b> après le délai ci-dessous. Cette action ne peut pas être annulée une fois la purge faite.</p>
        <Field label="Motif" htmlFor="close-reason"><textarea id="close-reason" className="input" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} /></Field>
        <Field label="Purge des données après (jours)" htmlFor="close-days"><input id="close-days" type="number" min={0} max={365} className="input w-28" value={days} onChange={(e) => setDays(Number(e.target.value))} /></Field>
        <Field label={`Tapez l'e-mail du client pour confirmer : ${c.email}`} htmlFor="close-confirm">
          <input id="close-confirm" className="input font-mono" autoComplete="off" spellCheck={false} value={t.typed} onChange={(e) => t.setTyped(e.target.value)} aria-invalid={!!t.typed && !t.ok} />
        </Field>
        <ErrorBox error={m.error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Annuler</button>
          <button className="btn-danger" disabled={!t.ok || reason.trim().length < 3 || m.isPending}>{m.isPending ? 'Fermeture…' : 'Fermer le compte'}</button>
        </div>
      </form>
    </Modal>
  );
}

function ImpersonateDialog({ c, open, onClose }: { c: CustomerDetail; open: boolean; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const [link, setLink] = useState<{ url: string; expires_at: string } | null>(null);
  const toast = useToast();
  const m = useMutation({
    // The tab is opened synchronously (inside the click) so pop-up blockers allow it, then pointed at the one-time link.
    mutationFn: async () => {
      const w = window.open('about:blank', '_blank');
      if (w) w.opener = null;
      try {
        const r = await post<{ url: string; expires_at: string }>(`/customers/${c.id}/impersonate`, { reason });
        if (w) { w.location.href = r.url; toast('Panneau du client ouvert dans un nouvel onglet'); } else setLink(r);
        return r;
      } catch (e) { w?.close(); throw e; }
    },
    onSuccess: () => { refresh(String(c.id)); },
  });
  const done = () => { setReason(''); setLink(null); m.reset(); onClose(); };
  return (
    <Modal open={open} onClose={done} title="Se connecter en tant que ce client">
      {m.isSuccess && !link ? (
        <div className="space-y-3"><p className="text-sm">Le panneau de {c.company || c.name} s'est ouvert dans un nouvel onglet. La session est journalisée et signalée au client.</p>
          <div className="flex justify-end"><button className="btn-primary" onClick={done}>Fermer</button></div></div>
      ) : link ? (
        <div className="space-y-3">
          <p className="text-sm">Le navigateur a bloqué l'ouverture automatique. Ce lien à usage unique expire à <When iso={link.expires_at} /> (60 s) :</p>
          <a href={link.url} target="_blank" rel="noopener noreferrer" className="btn-primary" onClick={done}><ExternalLink className="h-4 w-4" aria-hidden />Ouvrir le panneau du client</a>
        </div>
      ) : (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
          <p className="text-sm text-stone-600">Un lien à usage unique (valable 60 secondes) ouvre le panneau du client dans un nouvel onglet. L'accès est <b>journalisé</b> et <b>visible par le client</b>.</p>
          <Field label="Motif (ex. numéro de ticket)" htmlFor="imp-reason"><input id="imp-reason" className="input" value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} autoFocus /></Field>
          <ErrorBox error={m.error} />
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost" onClick={done}>Annuler</button>
            <button className="btn-primary" disabled={m.isPending || reason.trim().length < 3}><LogIn className="h-4 w-4" aria-hidden />{m.isPending ? 'Ouverture…' : 'Ouvrir le panneau'}</button>
          </div>
        </form>
      )}
    </Modal>
  );
}

function CreditDialog({ c, open, onClose }: { c: CustomerDetail; open: boolean; onClose: () => void }) {
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState(c.currency || 'USD');
  const [reason, setReason] = useState('');
  const cents = parseMoney(amount, currency);
  const m = useAction(String(c.id), 'credit', 'Avoir ajouté', () => { setAmount(''); setReason(''); onClose(); });
  return (
    <Modal open={open} onClose={() => { m.reset(); onClose(); }} title="Ajouter un avoir">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); m.mutate({ amount_cents: cents, currency, reason }); }}>
        <p className="text-sm text-stone-600">Le montant est déduit des prochaines factures du client.</p>
        <div className="flex gap-2">
          <div className="flex-1"><Field label="Montant" htmlFor="credit-amount" hint={decimalsFor(currency) === 0 ? 'Sans décimales.' : 'Ex. 10,00'}><input id="credit-amount" className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required /></Field></div>
          <Field label="Devise" htmlFor="credit-cur"><select id="credit-cur" className="input" value={currency} onChange={(e) => setCurrency(e.target.value)}><option value="USD">USD ($ US)</option><option value="XOF">XOF (F CFA)</option></select></Field>
        </div>
        <Field label="Motif" htmlFor="credit-reason"><input id="credit-reason" className="input" value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} /></Field>
        <ErrorBox error={m.error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Annuler</button>
          <button className="btn-primary" disabled={m.isPending || !cents || cents <= 0 || reason.trim().length < 3}>Ajouter {cents ? money(cents, currency) : ''}</button>
        </div>
      </form>
    </Modal>
  );
}

function EditDialog({ c, open, onClose }: { c: CustomerDetail; open: boolean; onClose: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ name: c.name, company: c.company ?? '', country: c.country ?? '', phone: c.phone ?? '', tags: c.tags.join(', ') });
  const m = useMutation({
    mutationFn: () => patch(`/customers/${c.id}`, { name: f.name, company: f.company || null, country: f.country.toUpperCase() || null, phone: f.phone || null, tags: f.tags.split(',').map((t) => t.trim()).filter(Boolean) }),
    onSuccess: () => { toast('Client modifié'); refresh(String(c.id)); onClose(); },
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal open={open} onClose={onClose} title="Modifier le client">
      <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
        <Field label="Nom" htmlFor="ed-name"><input id="ed-name" className="input" value={f.name} onChange={set('name')} required /></Field>
        <Field label="Société" htmlFor="ed-company"><input id="ed-company" className="input" value={f.company} onChange={set('company')} /></Field>
        <Field label="Pays (code ISO)" htmlFor="ed-country"><input id="ed-country" className="input uppercase" maxLength={2} value={f.country} onChange={set('country')} /></Field>
        <Field label="Téléphone" htmlFor="ed-phone"><input id="ed-phone" className="input" type="tel" value={f.phone} onChange={set('phone')} /></Field>
        <div className="sm:col-span-2"><Field label="Étiquettes (séparées par des virgules)" htmlFor="ed-tags"><input id="ed-tags" className="input" value={f.tags} onChange={set('tags')} /></Field></div>
        <div className="sm:col-span-2"><ErrorBox error={m.error} /></div>
        <div className="flex justify-end gap-2 sm:col-span-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Annuler</button>
          <button className="btn-primary" disabled={m.isPending}>Enregistrer</button>
        </div>
      </form>
    </Modal>
  );
}

export function ChangePlanDialog({ sub, open, onClose, customerId }: { sub: Subscription; open: boolean; onClose: () => void; customerId?: string }) {
  const toast = useToast();
  const plans = usePlans();
  const [planId, setPlanId] = useState('');
  const [prorate, setProrate] = useState(true);
  const plan = plans.data?.find((p) => String(p.id) === planId);
  const body = plan ? { plan_id: plan.id, prorate } : null;
  // Exact numbers from the API's dry run (`preview: true` computes the same proration and changes nothing).
  const preview = useQuery({
    queryKey: ['change-plan-preview', sub.id, planId, prorate], enabled: open && !!plan, retry: false, staleTime: 30_000,
    queryFn: () => post<{ proration: Proration }>(`/subscriptions/${sub.id}/change-plan`, { ...body, preview: true }),
  });
  const m = useMutation({
    mutationFn: () => post<{ proration?: Proration }>(`/subscriptions/${sub.id}/change-plan`, body),
    onSuccess: (r) => {
      const p = r?.proration;
      toast(p?.net_cents ? `Forfait modifié — ${p.net_cents > 0 ? `${money(p.net_cents, p.currency)} facturés` : `${money(-p.net_cents, p.currency)} crédités`} au prorata` : 'Forfait modifié');
      if (customerId) refresh(customerId); queryClient.invalidateQueries({ queryKey: ['subscriptions'] }); onClose();
    },
  });
  const p = preview.data?.proration;
  const mismatch = preview.error instanceof ApiError && preview.error.code === 'currency_mismatch';
  return (
    <Modal open={open} onClose={() => { m.reset(); onClose(); }} title="Changer de forfait">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
        <p className="text-sm text-stone-600">Forfait actuel : <b>{sub.plan.name}</b>, {money(sub.amount_cents, sub.currency)} pour {sub.servers_billed} serveur{sub.servers_billed > 1 ? 's' : ''}.</p>
        <Field label="Nouveau forfait" htmlFor="cp-plan">
          <select id="cp-plan" className="input" value={planId} onChange={(e) => setPlanId(e.target.value)} required>
            <option value="">Choisir…</option>
            {(plans.data ?? []).filter((x) => x.active && String(x.id) !== String(sub.plan.id)).map((x) => (
              <option key={x.id} value={String(x.id)}>{x.name} — {money(x.base_cents, x.currency)}/{x.interval === 'year' ? 'an' : 'mois'}, {x.included_servers} serveurs inclus</option>
            ))}
          </select>
        </Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={prorate} onChange={(e) => setProrate(e.target.checked)} />Appliquer le prorata sur la période en cours</label>
        {plan && (
          <div className={`rounded-md border border-stone-200 bg-stone-50 p-3 text-sm ${preview.isFetching ? 'opacity-70' : ''}`} aria-live="polite" aria-busy={preview.isFetching}>
            <div className="mb-1 font-medium">Aperçu exact (simulation, rien n'est modifié)</div>
            {preview.isLoading ? <p className="text-stone-500">Calcul…</p>
              : mismatch ? <p className="text-amber-900">Proratisation impossible entre deux devises : décochez le prorata pour changer de forfait.</p>
              : preview.error ? <ErrorBox error={preview.error} />
              : p && <Dl rows={[
                ['Nouveau montant', <>{money(p.new_amount_cents, p.currency)} / {plan.interval === 'year' ? 'an' : 'mois'} pour {p.servers} serveur{p.servers > 1 ? 's' : ''}</>],
                ['Période', <><When iso={p.period_start} date /> → <When iso={p.period_end} date /></>],
                ...(prorate ? [
                  ['Crédit du forfait actuel', money(p.credit_cents, p.currency)],
                  ['Coût du nouveau forfait', money(p.charge_cents, p.currency)],
                ] as [string, ReactNode][] : []),
                ['Ajustement immédiat', !prorate ? 'Aucun — le nouveau prix s’applique au prochain renouvellement'
                  : p.net_cents > 0 ? <b>{money(p.net_cents, p.currency)} facturés maintenant</b>
                  : p.net_cents < 0 ? <b>{money(-p.net_cents, p.currency)} crédités au client</b> : 'Aucun'],
              ]} />}
          </div>
        )}
        <ErrorBox error={m.error ?? plans.error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Annuler</button>
          <button className="btn-primary" disabled={!plan || m.isPending || mismatch || !!preview.error}>Changer de forfait</button>
        </div>
      </form>
    </Modal>
  );
}

export function CancelDialog({ sub, open, onClose, customerId }: { sub: Subscription; open: boolean; onClose: () => void; customerId?: string }) {
  const toast = useToast();
  const can = useCan();
  const [atEnd, setAtEnd] = useState(true);
  const [reason, setReason] = useState('');
  const m = useMutation({
    mutationFn: () => post(`/subscriptions/${sub.id}/cancel`, { at_period_end: atEnd, reason }),
    onSuccess: () => { toast(atEnd ? 'Résiliation programmée' : 'Abonnement résilié'); if (customerId) refresh(customerId); queryClient.invalidateQueries({ queryKey: ['subscriptions'] }); onClose(); },
  });
  return (
    <Modal open={open} onClose={() => { m.reset(); onClose(); }} title="Résilier l'abonnement">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
        <fieldset className="space-y-1.5">
          <legend className="label">Quand ?</legend>
          <label className="flex items-start gap-2 text-sm"><input type="radio" name="when" checked={atEnd} onChange={() => setAtEnd(true)} className="mt-1" /><span>À la fin de la période, le <b>{fmtDate(sub.current_period_end)}</b> (recommandé — reste réversible jusque-là)</span></label>
          {can('subscription.cancel_now') && <label className="flex items-start gap-2 text-sm"><input type="radio" name="when" checked={!atEnd} onChange={() => setAtEnd(false)} className="mt-1" /><span>Immédiatement</span></label>}
        </fieldset>
        <Field label="Motif" htmlFor="cancel-reason"><textarea id="cancel-reason" className="input" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} /></Field>
        <ErrorBox error={m.error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Annuler</button>
          <button className="btn-danger" disabled={m.isPending || reason.trim().length < 3}>Résilier</button>
        </div>
      </form>
    </Modal>
  );
}
