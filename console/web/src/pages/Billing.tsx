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
import { t } from '../i18n';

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
  const resume = useMutation({ mutationFn: (s: Subscription) => post(`/subscriptions/${s.id}/resume`), onSuccess: () => { toast(t('Subscription resumed')); queryClient.invalidateQueries({ queryKey: ['subscriptions'] }); } });
  const cols: Column<Subscription>[] = [
    { key: 'customer', header: t('Customer'), cell: (s) => <CustomerLink c={s.customer} /> },
    { key: 'plan', header: t('Plan'), cell: (s) => s.plan?.name },
    { key: 'status', header: t('Status'), sort: 'status', cell: (s) => <span className="flex flex-col items-start gap-0.5"><Status value={s.status} />{s.cancel_at_period_end && <span className="text-xs text-amber-800">{t('cancellation scheduled')}</span>}</span> },
    { key: 'amount', header: t('Amount'), sort: 'amount_cents', align: 'right', cell: (s) => <Money cents={s.amount_cents} currency={s.currency} /> },
    { key: 'servers', header: t('Servers'), align: 'right', cell: (s) => <span className="tabular">{s.servers_billed}</span>, hideBelow: 'md' },
    { key: 'provider', header: t('Provider'), cell: (s) => PROVIDER[s.provider] ?? s.provider, hideBelow: 'md' },
    { key: 'end', header: t('Renewal'), sort: 'current_period_end', cell: (s) => <When iso={s.current_period_end} date /> },
    ...(can('subscription.manage') ? [{ key: 'actions', header: <span className="sr-only">{t('Actions')}</span>, align: 'right' as const, cell: (s: Subscription) => (
      <span className="inline-flex gap-1">
        {s.status !== 'canceled' && <button className="btn-ghost btn-sm" onClick={() => setPlan(s)}>{t('Plan')}</button>}
        {s.cancel_at_period_end || s.status === 'canceled' ? <button className="btn-ghost btn-sm" onClick={() => resume.mutate(s)}>{t('Resume')}</button> : <button className="btn-ghost btn-sm text-red-700" onClick={() => setCancel(s)}>{t('Cancel subscription')}</button>}
      </span>
    ) }] : []),
  ];
  return (
    <>
      <PageHeader title={t('Subscriptions')} subtitle={l.query.data ? `${num(l.query.data.total)} abonnements` : undefined} />
      <Filters>
        <SearchInput label={t('Search')} placeholder={t('Customer, e-mail, reference')} value={l.params.q} onChange={(q) => l.set({ q })} />
        <Select id="s-status" label={t('Status')} value={l.params.status} onChange={(status) => l.set({ status })} options={[['trialing', t('Trial')], ['active', t('Active')], ['past_due', t('Unpaid')], ['canceled', t('Cancelled')]]} />
        <Select id="s-plan" label={t('Plan')} value={l.params.plan} onChange={(v) => l.set({ plan: v })} options={(plans.data ?? []).map((p) => [p.code, p.name])} />
        <Select id="s-prov" label={t('Provider')} value={l.params.provider} onChange={(provider) => l.set({ provider })} options={PROVIDERS} />
      </Filters>
      <ErrorBox error={resume.error} />
      <ListBody l={l} caption={t('Subscriptions')} columns={cols} rowKey={(s) => s.id} empty={t('No subscriptions.')} />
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
      <PageHeader title={t('Invoices')} subtitle={l.query.data ? t('{count} invoices', { count: num(l.query.data.total) }) : undefined} />
      <Filters>
        <SearchInput label={t('Search')} placeholder={t('Number, customer')} value={l.params.q} onChange={(q) => l.set({ q })} />
        <Select id="i-status" label={t('Status')} value={l.params.status} onChange={(status) => l.set({ status })} all={t('All')}
          options={[['draft', t('Draft')], ['open', t('To pay')], ['paid', t('Paid')], ['void', t('Voided')], ['uncollectible', t('Uncollectible')]]} />
        <Select id="i-cur" label={t('Currency')} value={l.params.currency} onChange={(currency) => l.set({ currency })} all={t('All currencies')} options={CURRENCIES} />
      </Filters>
      <ListBody l={l} caption={t('Invoices')} columns={invoiceColumns()} rowKey={(i) => i.id} href={(i) => `/factures/${i.id}`} empty={t('No invoices.')} />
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
  const voidM = useMutation({ mutationFn: () => post(`/invoices/${id}/void`, voidReason.trim() ? { reason: voidReason.trim() } : {}), onSuccess: () => done(t('Invoice voided')) });
  const paidM = useMutation({ mutationFn: () => post(`/invoices/${id}/mark-paid`, { method, reference }), onSuccess: () => done(t('Invoice marked paid')) });
  return (
    <>
      <Link to="/factures" className="mb-2 inline-flex items-center gap-1 text-xs text-stone-500 hover:text-stone-800"><ArrowLeft className="h-3.5 w-3.5" aria-hidden />{t('Invoices')}</Link>
      <Q q={q}>{(i) => {
        const open = i.status === 'open' || i.status === 'draft' || i.status === 'uncollectible';
        return (
          <>
            <PageHeader title={<span className="flex items-center gap-2"><span className="font-mono">{i.number}</span><Status value={i.status} /></span>}
              subtitle={<>{t('Total')}{' '}<b className="text-stone-800">{money(i.total_cents, i.currency)}</b></>}
              actions={<>
                <a className="btn-ghost" href={i.pdf_url || `/api/invoices/${i.id}/pdf`} target="_blank" rel="noopener noreferrer"><FileDown className="h-4 w-4" aria-hidden />PDF</a>
                {can('invoice.mark_paid') && open && <button className="btn-primary" onClick={() => setDialog('paid')}><CheckCircle2 className="h-4 w-4" aria-hidden />{t('Mark paid')}</button>}
                {can('invoice.void') && open && <button className="btn-danger" onClick={() => setDialog('void')}><Ban className="h-4 w-4" aria-hidden />{t('Void the invoice')}</button>}
              </>} />
            <div className="grid gap-4 lg:grid-cols-3">
              <section className="card overflow-x-auto lg:col-span-2" aria-labelledby="lines-t">
                <h2 id="lines-t" className="px-4 pt-3 text-sm font-semibold">{t('Lines')}</h2>
                <table className="mt-2 w-full min-w-[28rem]">
                  <thead><tr><th className="th">{t('Label')}</th><th className="th text-right">{t('Qty')}</th><th className="th text-right">{t('Unit price')}</th><th className="th text-right">{t('Total')}</th></tr></thead>
                  <tbody>{i.lines.map((ln, k) => (
                    <tr key={k}><td className="td whitespace-normal">{ln.label}</td><td className="td tabular text-right">{ln.quantity}</td><td className="td text-right"><Money cents={ln.unit_cents} currency={i.currency} /></td><td className="td text-right"><Money cents={ln.total_cents} currency={i.currency} /></td></tr>
                  ))}</tbody>
                  <tfoot><tr><th scope="row" colSpan={3} className="td text-right font-semibold">{t('Total')}</th><td className="td text-right font-semibold"><Money cents={i.total_cents} currency={i.currency} /></td></tr></tfoot>
                </table>
              </section>
              <SectionCard title={t('Details')}>
                <Dl rows={[[t('Customer'), <CustomerLink c={i.customer} />], [t('Issued'), <When iso={i.issued_at} />], [t('Due date'), <When iso={i.due_at} />], [t('Paid'), <When iso={i.paid_at} />], [t('Currency'), i.currency]]} />
              </SectionCard>
            </div>
            <Modal open={dialog === 'void'} onClose={() => setDialog(null)} title={t('Void invoice {number}', { number: i.number })}>
              <p className="mb-3 text-sm text-stone-600">{t('The invoice will no longer be due and can no longer be paid. Its number stays reserved (continuous numbering).')}</p>
              <div className="mb-3"><Field label={t('Reason (optional, logged)')} htmlFor="void-reason"><input id="void-reason" className="input" value={voidReason} onChange={(e) => setVoidReason(e.target.value)} /></Field></div>
              <ErrorBox error={voidM.error} />
              <div className="mt-3 flex justify-end gap-2"><button className="btn-ghost" onClick={() => setDialog(null)}>{t('Back')}</button><button className="btn-danger" disabled={voidM.isPending} onClick={() => voidM.mutate()}>{t('Void the invoice')}</button></div>
            </Modal>
            <Modal open={dialog === 'paid'} onClose={() => setDialog(null)} title={t('Mark invoice {number} paid', { number: i.number })}>
              <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); paidM.mutate(); }}>
                <p className="text-sm text-stone-600">{t('For a payment received outside a provider (transfer, cash, manual mobile money): {amount}.', { amount: money(i.total_cents, i.currency) })}</p>
                <Field label={t('Payment method')} htmlFor="mp-method"><select id="mp-method" className="input" value={method} onChange={(e) => setMethod(e.target.value)}>{Object.entries(METHOD).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
                <Field label={t('Reference (transfer no., transaction…)')} htmlFor="mp-ref"><input id="mp-ref" className="input" value={reference} onChange={(e) => setReference(e.target.value)} required /></Field>
                <ErrorBox error={paidM.error} />
                <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={() => setDialog(null)}>{t('Cancel')}</button><button className="btn-primary" disabled={paidM.isPending || !reference.trim()}>{t('Mark paid')}</button></div>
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
      <PageHeader title={t('Payments')} subtitle={l.query.data ? t('{count} payments', { count: num(l.query.data.total) }) : undefined} />
      <Filters>
        <SearchInput label={t('Search')} placeholder={t('Customer, provider reference')} value={l.params.q} onChange={(q) => l.set({ q })} />
        <Select id="p-status" label={t('Status')} value={l.params.status} onChange={(status) => l.set({ status })} options={[['succeeded', t('Succeeded')], ['failed', t('Failed')], ['pending', t('Pending')], ['refunded', t('Refunded')]]} />
        <Select id="p-prov" label={t('Provider')} value={l.params.provider} onChange={(provider) => l.set({ provider })} options={PROVIDERS} />
        <Select id="p-method" label={t('Method')} value={l.params.method} onChange={(method) => l.set({ method })} options={Object.entries(METHOD)} />
        <Select id="p-cur" label={t('Currency')} value={l.params.currency} onChange={(currency) => l.set({ currency })} all={t('All currencies')} options={CURRENCIES} />
      </Filters>
      <ListBody l={l} caption={t('Payments')} columns={paymentColumns(true, can('payment.refund') ? setRefund : undefined)} rowKey={(p) => p.id} empty={t('No payments.')} />
      <RefundDialog payment={refund} onClose={() => setRefund(null)} />
    </>
  );
}
