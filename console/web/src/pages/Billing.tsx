import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeft, Ban, CheckCircle2, FileDown } from 'lucide-react';
import { get, post, queryClient, type Invoice, type Payment, type Subscription } from '../api';
import { useCan } from '../auth';
import { invoiceColumns, METHOD, paymentColumns, PROVIDER, RefundDialog } from '../components/billing';
import { CustomerLink, DataTable, Dl, ErrorBox, Field, Filters, Loading, Modal, Money, PageHeader, Pagination, Q, SectionCard, Status, useToast, When, type Column } from '../components/ui';
import { money, num } from '../format';
import { useList } from '../list';
import { CancelDialog, ChangePlanDialog } from './Customer';
import { CURRENCIES, SearchInput, Select, usePlans } from './Customers';

const PROVIDERS: [string, string][] = Object.entries(PROVIDER).filter(([k]) => k !== 'fake');

function ListBody<T>({ l, caption, columns, rowKey, href, empty }: {
  l: ReturnType<typeof useList<T>>; caption: string; columns: Column<T>[]; rowKey: (r: T) => string | number; href?: (r: T) => string; empty: string;
}) {
  if (l.query.isLoading) return <Loading />;
  if (l.query.error) return <ErrorBox error={l.query.error} />;
  const d = l.query.data!;
  return (
    <div className={l.query.isFetching ? 'opacity-70 transition-opacity' : ''}>
      <DataTable caption={caption} rows={d.items} columns={columns} rowKey={rowKey} href={href} sort={l.sort} order={l.order} onSort={l.onSort} empty={empty} />
      <Pagination page={d.page} perPage={d.per_page} total={d.total} onPage={(page) => l.set({ page })} />
    </div>
  );
}

// ---------- subscriptions ----------
export function SubscriptionsPage() {
  const can = useCan();
  const l = useList<Subscription>('subscriptions', '/subscriptions', { filters: ['status', 'plan', 'provider'], sort: 'current_period_end', order: 'asc' });
  const plans = usePlans();
  const [plan, setPlan] = useState<Subscription | null>(null);
  const [cancel, setCancel] = useState<Subscription | null>(null);
  const toast = useToast();
  const resume = useMutation({ mutationFn: (s: Subscription) => post(`/subscriptions/${s.id}/resume`), onSuccess: () => { toast('Abonnement repris'); queryClient.invalidateQueries({ queryKey: ['subscriptions'] }); } });
  const cols: Column<Subscription>[] = [
    { key: 'customer', header: 'Client', cell: (s) => <CustomerLink c={s.customer} /> },
    { key: 'plan', header: 'Forfait', cell: (s) => s.plan?.name },
    { key: 'status', header: 'Statut', sort: 'status', cell: (s) => <span className="flex flex-col items-start gap-0.5"><Status value={s.status} />{s.cancel_at_period_end && <span className="text-xs text-amber-800">fin programmée</span>}</span> },
    { key: 'amount', header: 'Montant', sort: 'amount_cents', align: 'right', cell: (s) => <Money cents={s.amount_cents} currency={s.currency} /> },
    { key: 'servers', header: 'Serveurs', align: 'right', cell: (s) => <span className="tabular">{s.servers_billed}</span>, hideBelow: 'md' },
    { key: 'provider', header: 'Prestataire', cell: (s) => PROVIDER[s.provider] ?? s.provider, hideBelow: 'md' },
    { key: 'end', header: 'Renouvellement', sort: 'current_period_end', cell: (s) => <When iso={s.current_period_end} date /> },
    ...(can('subscription.manage') ? [{ key: 'actions', header: <span className="sr-only">Actions</span>, align: 'right' as const, cell: (s: Subscription) => (
      <span className="inline-flex gap-1">
        {s.status !== 'canceled' && <button className="btn-ghost btn-sm" onClick={() => setPlan(s)}>Forfait</button>}
        {s.cancel_at_period_end || s.status === 'canceled' ? <button className="btn-ghost btn-sm" onClick={() => resume.mutate(s)}>Reprendre</button> : <button className="btn-ghost btn-sm text-red-700" onClick={() => setCancel(s)}>Résilier</button>}
      </span>
    ) }] : []),
  ];
  return (
    <>
      <PageHeader title="Abonnements" subtitle={l.query.data ? `${num(l.query.data.total)} abonnements` : undefined} />
      <Filters>
        <SearchInput label="Rechercher" placeholder="Client, e-mail, référence" value={l.params.q} onChange={(q) => l.set({ q })} />
        <Select id="s-status" label="Statut" value={l.params.status} onChange={(status) => l.set({ status })} options={[['trialing', 'Essai'], ['active', 'Actif'], ['past_due', 'Impayé'], ['canceled', 'Résilié']]} />
        <Select id="s-plan" label="Forfait" value={l.params.plan} onChange={(v) => l.set({ plan: v })} options={(plans.data ?? []).map((p) => [p.code, p.name])} />
        <Select id="s-prov" label="Prestataire" value={l.params.provider} onChange={(provider) => l.set({ provider })} options={PROVIDERS} />
      </Filters>
      <ErrorBox error={resume.error} />
      <ListBody l={l} caption="Abonnements" columns={cols} rowKey={(s) => s.id} empty="Aucun abonnement." />
      {plan && <ChangePlanDialog sub={plan} open onClose={() => setPlan(null)} />}
      {cancel && <CancelDialog sub={cancel} open onClose={() => setCancel(null)} />}
    </>
  );
}

// ---------- invoices ----------
export function InvoicesPage() {
  const l = useList<Invoice>('invoices', '/invoices', { filters: ['status', 'currency'], sort: 'issued_at' });
  return (
    <>
      <PageHeader title="Factures" subtitle={l.query.data ? `${num(l.query.data.total)} factures` : undefined} />
      <Filters>
        <SearchInput label="Rechercher" placeholder="Numéro, client" value={l.params.q} onChange={(q) => l.set({ q })} />
        <Select id="i-status" label="Statut" value={l.params.status} onChange={(status) => l.set({ status })} all="Tous"
          options={[['draft', 'Brouillon'], ['open', 'À payer'], ['paid', 'Payée'], ['void', 'Annulée'], ['uncollectible', 'Irrécouvrable']]} />
        <Select id="i-cur" label="Devise" value={l.params.currency} onChange={(currency) => l.set({ currency })} all="Toutes" options={CURRENCIES} />
      </Filters>
      <ListBody l={l} caption="Factures" columns={invoiceColumns()} rowKey={(i) => i.id} href={(i) => `/factures/${i.id}`} empty="Aucune facture." />
    </>
  );
}

export function InvoicePage() {
  const { id = '' } = useParams();
  const can = useCan();
  const toast = useToast();
  const q = useQuery({ queryKey: ['invoice', id], queryFn: () => get<Invoice>(`/invoices/${id}`) });
  const [dialog, setDialog] = useState<null | 'void' | 'paid'>(null);
  const [method, setMethod] = useState('bank');
  const [reference, setReference] = useState('');
  const [voidReason, setVoidReason] = useState('');
  const done = (msg: string) => { toast(msg); queryClient.invalidateQueries({ queryKey: ['invoice', id] }); queryClient.invalidateQueries({ queryKey: ['invoices'] }); queryClient.invalidateQueries({ queryKey: ['customer'] }); setDialog(null); };
  const voidM = useMutation({ mutationFn: () => post(`/invoices/${id}/void`, voidReason.trim() ? { reason: voidReason.trim() } : {}), onSuccess: () => done('Facture annulée') });
  const paidM = useMutation({ mutationFn: () => post(`/invoices/${id}/mark-paid`, { method, reference }), onSuccess: () => done('Facture marquée payée') });
  return (
    <>
      <Link to="/factures" className="mb-2 inline-flex items-center gap-1 text-xs text-stone-500 hover:text-stone-800"><ArrowLeft className="h-3.5 w-3.5" aria-hidden />Factures</Link>
      <Q q={q}>{(i) => {
        const open = i.status === 'open' || i.status === 'draft' || i.status === 'uncollectible';
        return (
          <>
            <PageHeader title={<span className="flex items-center gap-2"><span className="font-mono">{i.number}</span><Status value={i.status} /></span>}
              subtitle={<>Total <b className="text-stone-800">{money(i.total_cents, i.currency)}</b></>}
              actions={<>
                <a className="btn-ghost" href={i.pdf_url || `/api/invoices/${i.id}/pdf`} target="_blank" rel="noopener noreferrer"><FileDown className="h-4 w-4" aria-hidden />PDF</a>
                {can('invoice.mark_paid') && open && <button className="btn-primary" onClick={() => setDialog('paid')}><CheckCircle2 className="h-4 w-4" aria-hidden />Marquer payée</button>}
                {can('invoice.void') && open && <button className="btn-danger" onClick={() => setDialog('void')}><Ban className="h-4 w-4" aria-hidden />Annuler la facture</button>}
              </>} />
            <div className="grid gap-4 lg:grid-cols-3">
              <section className="card overflow-x-auto lg:col-span-2" aria-labelledby="lines-t">
                <h2 id="lines-t" className="px-4 pt-3 text-sm font-semibold">Lignes</h2>
                <table className="mt-2 w-full min-w-[28rem]">
                  <thead><tr><th className="th">Libellé</th><th className="th text-right">Qté</th><th className="th text-right">Prix unitaire</th><th className="th text-right">Total</th></tr></thead>
                  <tbody>{i.lines.map((ln, k) => (
                    <tr key={k}><td className="td whitespace-normal">{ln.label}</td><td className="td tabular text-right">{ln.quantity}</td><td className="td text-right"><Money cents={ln.unit_cents} currency={i.currency} /></td><td className="td text-right"><Money cents={ln.total_cents} currency={i.currency} /></td></tr>
                  ))}</tbody>
                  <tfoot><tr><th scope="row" colSpan={3} className="td text-right font-semibold">Total</th><td className="td text-right font-semibold"><Money cents={i.total_cents} currency={i.currency} /></td></tr></tfoot>
                </table>
              </section>
              <SectionCard title="Détails">
                <Dl rows={[['Client', <CustomerLink c={i.customer} />], ['Émise', <When iso={i.issued_at} />], ['Échéance', <When iso={i.due_at} />], ['Payée', <When iso={i.paid_at} />], ['Devise', i.currency]]} />
              </SectionCard>
            </div>
            <Modal open={dialog === 'void'} onClose={() => setDialog(null)} title={`Annuler la facture ${i.number}`}>
              <p className="mb-3 text-sm text-stone-600">La facture ne sera plus due et ne pourra plus être payée. Son numéro reste réservé (numérotation continue).</p>
              <div className="mb-3"><Field label="Motif (facultatif, journalisé)" htmlFor="void-reason"><input id="void-reason" className="input" value={voidReason} onChange={(e) => setVoidReason(e.target.value)} /></Field></div>
              <ErrorBox error={voidM.error} />
              <div className="mt-3 flex justify-end gap-2"><button className="btn-ghost" onClick={() => setDialog(null)}>Retour</button><button className="btn-danger" disabled={voidM.isPending} onClick={() => voidM.mutate()}>Annuler la facture</button></div>
            </Modal>
            <Modal open={dialog === 'paid'} onClose={() => setDialog(null)} title={`Marquer la facture ${i.number} payée`}>
              <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); paidM.mutate(); }}>
                <p className="text-sm text-stone-600">Pour un paiement reçu hors prestataire (virement, espèces, mobile money manuel) : {money(i.total_cents, i.currency)}.</p>
                <Field label="Moyen de paiement" htmlFor="mp-method"><select id="mp-method" className="input" value={method} onChange={(e) => setMethod(e.target.value)}>{Object.entries(METHOD).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
                <Field label="Référence (n° de virement, transaction…)" htmlFor="mp-ref"><input id="mp-ref" className="input" value={reference} onChange={(e) => setReference(e.target.value)} required /></Field>
                <ErrorBox error={paidM.error} />
                <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={() => setDialog(null)}>Annuler</button><button className="btn-primary" disabled={paidM.isPending || !reference.trim()}>Marquer payée</button></div>
              </form>
            </Modal>
          </>
        );
      }}</Q>
    </>
  );
}

// ---------- payments ----------
export function PaymentsPage() {
  const can = useCan();
  const l = useList<Payment>('payments', '/payments', { filters: ['status', 'provider', 'method', 'currency'], sort: 'created_at' });
  const [refund, setRefund] = useState<Payment | null>(null);
  return (
    <>
      <PageHeader title="Paiements" subtitle={l.query.data ? `${num(l.query.data.total)} paiements` : undefined} />
      <Filters>
        <SearchInput label="Rechercher" placeholder="Client, référence prestataire" value={l.params.q} onChange={(q) => l.set({ q })} />
        <Select id="p-status" label="Statut" value={l.params.status} onChange={(status) => l.set({ status })} options={[['succeeded', 'Réussi'], ['failed', 'Échec'], ['pending', 'En attente'], ['refunded', 'Remboursé']]} />
        <Select id="p-prov" label="Prestataire" value={l.params.provider} onChange={(provider) => l.set({ provider })} options={PROVIDERS} />
        <Select id="p-method" label="Moyen" value={l.params.method} onChange={(method) => l.set({ method })} options={Object.entries(METHOD)} />
        <Select id="p-cur" label="Devise" value={l.params.currency} onChange={(currency) => l.set({ currency })} all="Toutes" options={CURRENCIES} />
      </Filters>
      <ListBody l={l} caption="Paiements" columns={paymentColumns(true, can('payment.refund') ? setRefund : undefined)} rowKey={(p) => p.id} empty="Aucun paiement." />
      <RefundDialog payment={refund} onClose={() => setRefund(null)} />
    </>
  );
}
