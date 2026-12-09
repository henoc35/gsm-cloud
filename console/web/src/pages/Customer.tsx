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
import { t } from '../i18n';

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
      <Link to="/clients" className="mb-2 inline-flex items-center gap-1 text-xs text-stone-500 hover:text-stone-800"><ArrowLeft className="h-3.5 w-3.5" aria-hidden />{t('Customers')}</Link>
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
          {can('customer.impersonate') && c.status !== 'closed' && <button className="btn-ghost" onClick={() => setDialog('impersonate')}><LogIn className="h-4 w-4" aria-hidden />{t('Sign in as')}</button>}
          {can('customer.credit') && c.status !== 'closed' && <button className="btn-ghost" onClick={() => setDialog('credit')}><Wallet className="h-4 w-4" aria-hidden />{t('Add a credit')}</button>}
          {can('customer.suspend') && c.status !== 'closed' && (c.status === 'suspended'
            ? <button className="btn-ghost" onClick={() => setDialog('unsuspend')}><PlayCircle className="h-4 w-4" aria-hidden />{t('Reactivate')}</button>
            : <button className="btn-danger" onClick={() => setDialog('suspend')}><Ban className="h-4 w-4" aria-hidden />{t('Suspend')}</button>)}
          {can('customer.close') && c.status !== 'closed' && <button className="btn-danger" onClick={() => setDialog('close')}><XOctagon className="h-4 w-4" aria-hidden />{t('Close the account')}</button>}
        </>}
      />
      {c.status === 'suspended' && (
        <div className="mb-4 flex gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-900" role="status">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <p><b>{t('Account suspended')}{c.suspend_reason ? ` — ${c.suspend_reason}` : ''}.</b>{' '}{t('The customer\'s panel is read-only (no changes, no new deployments), but')}{' '}<b>{t('its sites keep running')}</b>{' '}{t('and stay reachable by their visitors.')}</p>
        </div>
      )}
      {c.status === 'closed' && (
        <div className="mb-4 rounded-md border border-stone-300 bg-stone-100 p-3 text-sm text-stone-700" role="status">{t('Account closed')}{c.closed_at ? t(' on {value}', { value: fmtDate(c.closed_at) }) : ''}{t('. Data will be purged')} {c.purge_after ? t('on {value}', { value: fmtDate(c.purge_after) }) : t('at the end of the delay chosen when closing')}.</div>
      )}
      <TabBar base={base} current={tab} tabs={[
        ['apercu', t('Overview')], ['abonnement', t('Subscription')], ['serveurs', t('Servers'), c.servers.length], ['factures', t('Invoices'), c.invoices.length],
        ['paiements', t('Payments'), c.payments.length], ['notes', t('Notes'), c.notes.length], ['activite', t('Activity')],
      ]} />
      {tab === 'apercu' && <Overview c={c} onEdit={() => setDialog('edit')} />}
      {tab === 'abonnement' && <SubscriptionTab c={c} onPlan={() => setDialog('plan')} onCancel={() => setDialog('cancel')} />}
      {tab === 'serveurs' && <DataTable caption={t('Customer\'s servers')} rows={c.servers} columns={serverColumns(false)} rowKey={(s) => s.id} empty={t('No servers.')} />}
      {tab === 'factures' && <DataTable caption={t('Latest invoices')} rows={c.invoices} columns={invoiceColumns(false)} rowKey={(i) => i.id} href={(i) => `/factures/${i.id}`} empty={t('No invoices.')} />}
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
      <SectionCard title={t('Identity')} className="lg:col-span-2" actions={can('customer.edit') && c.status !== 'closed' ? <button className="btn-ghost btn-sm" onClick={onEdit}><Pencil className="h-3.5 w-3.5" aria-hidden />{t('Edit')}</button> : undefined}>
        <Dl rows={[
          [t('Name'), c.name], [t('Company'), c.company || '—'], ['E-mail', <a className="text-brand-700 hover:underline" href={`mailto:${c.email}`}>{c.email}</a>],
          [t('Phone'), c.phone || '—'], [t('Country'), COUNTRY(c.country)], [t('Id'), <code className="font-mono text-xs">{c.id}</code>],
          [t('Sign-up'), <When iso={c.created_at} />], [t('Last sign-in'), <When iso={c.last_login_at} />],
          [t('Customer\'s 2FA'), c.mfa_enabled ? t('On') : t('Off')],
        ]} />
      </SectionCard>
      <SectionCard title={t('Account')}>
        <Dl rows={[
          [t('Status'), <Status value={c.status} />], [t('Plan'), c.plan?.name ?? t('None')], ['MRR', <Money cents={c.mrr_cents} currency={c.currency} className="font-semibold" />],
          [t('Available credit'), c.credit_balance?.some((b) => b.cents)
            ? <span className="flex flex-col">{c.credit_balance.filter((b) => b.cents).map((b) => <Money key={b.currency} cents={b.cents} currency={b.currency} />)}</span>
            : <Money cents={c.credit_balance_cents ?? 0} currency={c.currency} />] as [string, ReactNode],
          [t('Panel'), c.panels?.length ? <span className="flex flex-col gap-0.5">{c.panels.map((p) => (
            <span key={p.id} className="flex flex-wrap items-center gap-1.5"><a href={p.url} target="_blank" rel="noopener noreferrer" className="truncate font-mono text-xs text-brand-700 hover:underline">{p.url.replace(/^https?:\/\//, '')}</a><Status value={p.status} /><code className="text-xs text-stone-500">{p.version}</code></span>
          ))}</span> : t('None')],
          [t('Servers'), String(c.servers_count)], [t('Internal notes'), String(c.notes_count)],
          [t('Tags'), c.tags.length ? <span className="flex flex-wrap gap-1">{c.tags.map((t) => <span key={t} className="rounded bg-stone-100 px-1.5 text-xs text-stone-700">{t}</span>)}</span> : '—'],
        ]} />
      </SectionCard>
    </div>
  );
}

function SubscriptionTab({ c, onPlan, onCancel }: { c: CustomerDetail; onPlan: () => void; onCancel: () => void }) {
  const can = useCan();
  const toast = useToast();
  const s = c.subscription;
  const resume = useMutation({ mutationFn: () => post(`/subscriptions/${s!.id}/resume`), onSuccess: () => { toast(t('Subscription resumed')); refresh(String(c.id)); queryClient.invalidateQueries({ queryKey: ['subscriptions'] }); } });
  if (!s) return <Empty>{t('No subscriptions.')}</Empty>;
  const manage = can('subscription.manage') && c.status !== 'closed';
  const ended = s.status === 'canceled';
  return (
    <SectionCard title={<span className="flex items-center gap-2">{s.plan.name}<Status value={s.status} /></span>} actions={manage && <>
      {!ended && <button className="btn-ghost btn-sm" onClick={onPlan}>{t('Change plan')}</button>}
      {(s.cancel_at_period_end || ended) ? <button className="btn-ghost btn-sm" onClick={() => resume.mutate()} disabled={resume.isPending}>{t('Resume the subscription')}</button>
        : <button className="btn-danger btn-sm" onClick={onCancel}>{t('Cancel subscription')}</button>}
    </>}>
      {s.cancel_at_period_end && <p className="mb-3 rounded-md bg-amber-50 p-2.5 text-sm text-amber-900" role="status">{t('Cancellation scheduled: the subscription ends on')} <b>{fmtDate(s.current_period_end)}</b>.</p>}
      <Dl rows={[
        [t('Amount'), <><Money cents={s.amount_cents} currency={s.currency} className="font-semibold" /> / {s.plan.interval === 'year' ? 'an' : 'mois'}</>],
        [t('Billed servers'), t('{servers_billed} ({included_servers} included, then {value} per server)', { servers_billed: s.servers_billed, included_servers: s.plan.included_servers, value: money(s.plan.extra_server_cents, s.plan.currency) })],
        [t('Current period'), <><When iso={s.current_period_start} date /> → <When iso={s.current_period_end} date /></>],
        [t('Provider'), <>{PROVIDER[s.provider] ?? s.provider}{s.provider_ref && <code className="ml-2 font-mono text-xs text-stone-500">{s.provider_ref}</code>}</>],
        [t('Id'), <code className="font-mono text-xs">{s.id}</code>],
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
      <DataTable caption={t('Latest payments')} rows={c.payments} columns={paymentColumns(false, can('payment.refund') ? setRefund : undefined)} rowKey={(p) => p.id} empty={t('No payments.')} />
      <RefundDialog payment={refund} onClose={() => setRefund(null)} />
    </>
  );
}

const authorName = (a: Note['author'] | null | undefined) => a?.name || t('Team');

function NotesTab({ c }: { c: CustomerDetail }) {
  const can = useCan();
  const toast = useToast();
  const [body, setBody] = useState('');
  const id = String(c.id);
  const add = useMutation({ mutationFn: () => post(`/customers/${id}/notes`, { body }), onSuccess: () => { setBody(''); toast(t('Note added')); refresh(id); } });
  const remove = useMutation({ mutationFn: (noteId: string | number) => del(`/customers/${id}/notes/${noteId}`), onSuccess: () => { toast(t('Note deleted')); refresh(id); } });
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="space-y-2 lg:col-span-2">
        {c.notes.length ? c.notes.map((n) => (
          <article key={n.id} className="card p-3">
            <header className="mb-1 flex items-center justify-between gap-2 text-xs text-stone-500">
              <span><b className="text-stone-700">{authorName(n.author)}</b> · <When iso={n.created_at} /></span>
              {can('customer.notes') && <button className="rounded p-1 text-stone-400 hover:bg-red-50 hover:text-red-700" aria-label={t('Delete the note')} onClick={() => { if (confirm(t('Delete this note?'))) remove.mutate(n.id); }}><Trash2 className="h-3.5 w-3.5" /></button>}
            </header>
            <p className="text-sm whitespace-pre-wrap">{n.body}</p>
          </article>
        )) : <Empty>{t('No internal notes.')}</Empty>}
        <ErrorBox error={remove.error} />
      </div>
      {can('customer.notes') && (
        <form className="card space-y-2 self-start p-3" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
          <Field label={t('New internal note')} htmlFor="note-body" hint={t('Only visible to the Navirack Cloud team.')}><textarea id="note-body" className="input" rows={4} value={body} onChange={(e) => setBody(e.target.value)} required /></Field>
          <ErrorBox error={add.error} />
          <button className="btn-primary" disabled={add.isPending || !body.trim()}><Plus className="h-4 w-4" aria-hidden />{t('Add')}</button>
        </form>
      )}
    </div>
  );
}

function ActivityTab({ c }: { c: CustomerDetail }) {
  if (!c.events.length) return <Empty>{t('No recent activity.')}</Empty>;
  return (
    <ol className="card divide-y divide-stone-100" aria-label={t('Last 50 events')}>
      {c.events.map((e, i) => (
        <li key={e.id ?? i} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-3 py-2 text-sm">
          <span className="w-32 shrink-0 text-xs text-stone-500"><When iso={e.created_at} /></span>
          <code className="rounded bg-stone-100 px-1.5 text-xs text-stone-700">{e.type}</code>
          <span className="min-w-0 flex-1 whitespace-normal">{e.message}</span>
          {e.visible_to_customer && <span className="rounded bg-sky-50 px-1.5 text-[11px] text-sky-800 ring-1 ring-sky-200 ring-inset">{t('visible to the customer')}</span>}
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
  const m = useAction(id, un ? 'unsuspend' : 'suspend', un ? t('Account reactivated') : t('Account suspended'), () => { setReason(''); onClose(); });
  return (
    <Modal open={open} onClose={() => { m.reset(); onClose(); }} title={un ? t('Reactivate the account') : t('Suspend the account')}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); m.mutate(un ? {} : { reason }); }}>
        {un ? <p className="text-sm text-stone-600">{t('The customer gets full use of their panel back.')}</p> : (
          <>
            <div className="rounded-md border border-sky-200 bg-sky-50 p-2.5 text-sm text-sky-900">
              {t('The panel of {name} becomes', { name: c.company || c.name })} <b>{t('read-only')}</b>. <b>{t('The sites keep running')}</b>{t(': nothing is stopped or deleted. The customer sees the reason.')}
            </div>
            <Field label={t('Reason (visible to the customer and logged)')} htmlFor="susp-reason"><textarea id="susp-reason" className="input" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} /></Field>
          </>
        )}
        <ErrorBox error={m.error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>{t('Cancel')}</button>
          <button className={un ? 'btn-primary' : 'btn-danger'} disabled={m.isPending || (!un && reason.trim().length < 3)}>{un ? t('Reactivate') : t('Suspend')}</button>
        </div>
      </form>
    </Modal>
  );
}

function CloseDialog({ c, open, onClose }: { c: CustomerDetail; open: boolean; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const [days, setDays] = useState(30);
  const confirmState = useTyped(c.email);
  const m = useAction(String(c.id), 'close', t('Account closed'), onClose);
  return (
    <Modal open={open} onClose={() => { m.reset(); confirmState.setTyped(''); onClose(); }} title={t('Close the account for good')}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); m.mutate({ reason, purge_after_days: days, confirm: confirmState.typed.trim() }); }}>
        <p className="rounded-md border border-red-200 bg-red-50 p-2.5 text-sm text-red-900">{t('The subscription is stopped, panel access is removed and all data (sites, backups, managed servers) is')} <b>{t('purged')}</b>{' '}{t('after the delay below. This cannot be undone once the purge is done.')}</p>
        <Field label={t('Reason')} htmlFor="close-reason"><textarea id="close-reason" className="input" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} /></Field>
        <Field label={t('Purge data after (days)')} htmlFor="close-days"><input id="close-days" type="number" min={0} max={365} className="input w-28" value={days} onChange={(e) => setDays(Number(e.target.value))} /></Field>
        <Field label={t('Type the customer\'s e-mail to confirm: {email}', { email: c.email })} htmlFor="close-confirm">
          <input id="close-confirm" className="input font-mono" autoComplete="off" spellCheck={false} value={confirmState.typed} onChange={(e) => confirmState.setTyped(e.target.value)} aria-invalid={!!confirmState.typed && !confirmState.ok} />
        </Field>
        <ErrorBox error={m.error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>{t('Cancel')}</button>
          <button className="btn-danger" disabled={!confirmState.ok || reason.trim().length < 3 || m.isPending}>{m.isPending ? t('Closing…') : t('Close the account')}</button>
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
        if (w) { w.location.href = r.url; toast(t('Customer panel opened in a new tab')); } else setLink(r);
        return r;
      } catch (e) { w?.close(); throw e; }
    },
    onSuccess: () => { refresh(String(c.id)); },
  });
  const done = () => { setReason(''); setLink(null); m.reset(); onClose(); };
  return (
    <Modal open={open} onClose={done} title={t('Sign in as this customer')}>
      {m.isSuccess && !link ? (
        <div className="space-y-3"><p className="text-sm">{t('The panel of {name} opened in a new tab. The session is logged and reported to the customer.', { name: c.company || c.name })}</p>
          <div className="flex justify-end"><button className="btn-primary" onClick={done}>{t('Close')}</button></div></div>
      ) : link ? (
        <div className="space-y-3">
          <p className="text-sm">{t('The browser blocked the automatic opening. This one-time link expires at')} <When iso={link.expires_at} /> (60 s):</p>
          <a href={link.url} target="_blank" rel="noopener noreferrer" className="btn-primary" onClick={done}><ExternalLink className="h-4 w-4" aria-hidden />{t('Open the customer\'s panel')}</a>
        </div>
      ) : (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
          <p className="text-sm text-stone-600">{t('A one-time link (valid for 60 seconds) opens the customer panel in a new tab. Access is')} <b>{t('logged')}</b> {t('and')} <b>{t('visible to the customer')}</b>.</p>
          <Field label={t('Reason (e.g. ticket number)')} htmlFor="imp-reason"><input id="imp-reason" className="input" value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} autoFocus /></Field>
          <ErrorBox error={m.error} />
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost" onClick={done}>{t('Cancel')}</button>
            <button className="btn-primary" disabled={m.isPending || reason.trim().length < 3}><LogIn className="h-4 w-4" aria-hidden />{m.isPending ? t('Opening…') : t('Open the panel')}</button>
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
  const m = useAction(String(c.id), 'credit', t('Credit added'), () => { setAmount(''); setReason(''); onClose(); });
  return (
    <Modal open={open} onClose={() => { m.reset(); onClose(); }} title={t('Add a credit')}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); m.mutate({ amount_cents: cents, currency, reason }); }}>
        <p className="text-sm text-stone-600">{t('The amount is deducted from the customer\'s next invoices.')}</p>
        <div className="flex gap-2">
          <div className="flex-1"><Field label={t('Amount')} htmlFor="credit-amount" hint={decimalsFor(currency) === 0 ? t('No decimals.') : t('E.g. 10.00')}><input id="credit-amount" className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required /></Field></div>
          <Field label={t('Currency')} htmlFor="credit-cur"><select id="credit-cur" className="input" value={currency} onChange={(e) => setCurrency(e.target.value)}><option value="USD">USD ($ US)</option><option value="XOF">XOF (F CFA)</option></select></Field>
        </div>
        <Field label={t('Reason')} htmlFor="credit-reason"><input id="credit-reason" className="input" value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} /></Field>
        <ErrorBox error={m.error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>{t('Cancel')}</button>
          <button className="btn-primary" disabled={m.isPending || !cents || cents <= 0 || reason.trim().length < 3}>{t('Add')} {cents ? money(cents, currency) : ''}</button>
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
    onSuccess: () => { toast(t('Customer updated')); refresh(String(c.id)); onClose(); },
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal open={open} onClose={onClose} title={t('Edit the customer')}>
      <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
        <Field label={t('Name')} htmlFor="ed-name"><input id="ed-name" className="input" value={f.name} onChange={set('name')} required /></Field>
        <Field label={t('Company')} htmlFor="ed-company"><input id="ed-company" className="input" value={f.company} onChange={set('company')} /></Field>
        <Field label={t('Country (ISO code)')} htmlFor="ed-country"><input id="ed-country" className="input uppercase" maxLength={2} value={f.country} onChange={set('country')} /></Field>
        <Field label={t('Phone')} htmlFor="ed-phone"><input id="ed-phone" className="input" type="tel" value={f.phone} onChange={set('phone')} /></Field>
        <div className="sm:col-span-2"><Field label={t('Tags (comma-separated)')} htmlFor="ed-tags"><input id="ed-tags" className="input" value={f.tags} onChange={set('tags')} /></Field></div>
        <div className="sm:col-span-2"><ErrorBox error={m.error} /></div>
        <div className="flex justify-end gap-2 sm:col-span-2">
          <button type="button" className="btn-ghost" onClick={onClose}>{t('Cancel')}</button>
          <button className="btn-primary" disabled={m.isPending}>{t('Save')}</button>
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
      toast(p?.net_cents ? (p.net_cents > 0 ? t('Plan changed: {amount} charged, prorated', { amount: money(p.net_cents, p.currency) }) : t('Plan changed: {amount} credited, prorated', { amount: money(-p.net_cents, p.currency) })) : t('Plan changed'));
      if (customerId) refresh(customerId); queryClient.invalidateQueries({ queryKey: ['subscriptions'] }); onClose();
    },
  });
  const p = preview.data?.proration;
  const mismatch = preview.error instanceof ApiError && preview.error.code === 'currency_mismatch';
  return (
    <Modal open={open} onClose={() => { m.reset(); onClose(); }} title={t('Change plan')}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
        <p className="text-sm text-stone-600">{t('Current plan:')} <b>{sub.plan.name}</b>, {money(sub.amount_cents, sub.currency)} pour {sub.servers_billed} serveur{sub.servers_billed > 1 ? 's' : ''}.</p>
        <Field label={t('New plan')} htmlFor="cp-plan">
          <select id="cp-plan" className="input" value={planId} onChange={(e) => setPlanId(e.target.value)} required>
            <option value="">{t('Choose…')}</option>
            {(plans.data ?? []).filter((x) => x.active && String(x.id) !== String(sub.plan.id)).map((x) => (
              <option key={x.id} value={String(x.id)}>{x.name} — {money(x.base_cents, x.currency)}/{x.interval === 'year' ? 'an' : 'mois'}, {x.included_servers} serveurs inclus</option>
            ))}
          </select>
        </Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={prorate} onChange={(e) => setProrate(e.target.checked)} />{t('Prorate over the current period')}</label>
        {plan && (
          <div className={`rounded-md border border-stone-200 bg-stone-50 p-3 text-sm ${preview.isFetching ? 'opacity-70' : ''}`} aria-live="polite" aria-busy={preview.isFetching}>
            <div className="mb-1 font-medium">{t('Exact preview (simulation, nothing is changed)')}</div>
            {preview.isLoading ? <p className="text-stone-500">{t('Calculating…')}</p>
              : mismatch ? <p className="text-amber-900">{t('Proration is impossible between two currencies: untick proration to change the plan.')}</p>
              : preview.error ? <ErrorBox error={preview.error} />
              : p && <Dl rows={[
                [t('New amount'), plan.interval === 'year' ? t('{amount} / year for {count} server(s)', { amount: money(p.new_amount_cents, p.currency), count: p.servers }) : t('{amount} / month for {count} server(s)', { amount: money(p.new_amount_cents, p.currency), count: p.servers })],
                [t('Period'), <><When iso={p.period_start} date /> → <When iso={p.period_end} date /></>],
                ...(prorate ? [
                  [t('Credit for the current plan'), money(p.credit_cents, p.currency)],
                  [t('Cost of the new plan'), money(p.charge_cents, p.currency)],
                ] as [string, ReactNode][] : []),
                [t('Immediate adjustment'), !prorate ? t('None: the new price applies at the next renewal')
                  : p.net_cents > 0 ? <b>{t('{amount} charged now', { amount: money(p.net_cents, p.currency) })}</b>
                  : p.net_cents < 0 ? <b>{t('{amount} credited to the customer', { amount: money(-p.net_cents, p.currency) })}</b> : t('None')],
              ]} />}
          </div>
        )}
        <ErrorBox error={m.error ?? plans.error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>{t('Cancel')}</button>
          <button className="btn-primary" disabled={!plan || m.isPending || mismatch || !!preview.error}>{t('Change plan')}</button>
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
    onSuccess: () => { toast(atEnd ? t('Cancellation scheduled') : t('Subscription cancelled')); if (customerId) refresh(customerId); queryClient.invalidateQueries({ queryKey: ['subscriptions'] }); onClose(); },
  });
  return (
    <Modal open={open} onClose={() => { m.reset(); onClose(); }} title={t('Cancel the subscription')}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
        <fieldset className="space-y-1.5">
          <legend className="label">{t('When?')}</legend>
          <label className="flex items-start gap-2 text-sm"><input type="radio" name="when" checked={atEnd} onChange={() => setAtEnd(true)} className="mt-1" /><span>{t('At the end of the period, the')}{' '}<b>{fmtDate(sub.current_period_end)}</b>{' '}{t('(recommended, reversible until then)')}</span></label>
          {can('subscription.cancel_now') && <label className="flex items-start gap-2 text-sm"><input type="radio" name="when" checked={!atEnd} onChange={() => setAtEnd(false)} className="mt-1" /><span>{t('Immediately')}</span></label>}
        </fieldset>
        <Field label={t('Reason')} htmlFor="cancel-reason"><textarea id="cancel-reason" className="input" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} /></Field>
        <ErrorBox error={m.error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>{t('Cancel')}</button>
          <button className="btn-danger" disabled={m.isPending || reason.trim().length < 3}>{t('Cancel subscription')}</button>
        </div>
      </form>
    </Modal>
  );
}
