import { useState } from 'react';
import { Link } from 'react-router';
import { useMutation } from '@tanstack/react-query';
import { post, queryClient, type Invoice, type Payment, type Server } from '../api';
import { ago, decimalsFor, money, parseMoney } from '../format';
import { CustomerLink, ErrorBox, Field, Meter, Modal, Money, Status, useToast, When, type Column } from './ui';

export const METHOD: Record<string, string> = { card: 'Carte', mobile_money: 'Mobile money', bank: 'Virement', manual: 'Manuel' };
export const PROVIDER: Record<string, string> = { polar: 'Polar', paddle: 'Paddle', paystack: 'Paystack', cinetpay: 'CinetPay', manual: 'Manuel', fake: 'Test' };

export function invoiceColumns(withCustomer = true): Column<Invoice>[] {
  return [
    { key: 'number', header: 'Numéro', sort: 'number', cell: (i) => <Link to={`/factures/${i.id}`} className="font-mono text-xs font-medium text-brand-800 hover:underline">{i.number}</Link> },
    ...(withCustomer ? [{ key: 'customer', header: 'Client', cell: (i: Invoice) => <CustomerLink c={i.customer} /> }] : []),
    { key: 'status', header: 'Statut', sort: 'status', cell: (i) => <Status value={i.status} /> },
    { key: 'total', header: 'Montant', sort: 'total_cents', align: 'right', cell: (i) => <Money cents={i.total_cents} currency={i.currency} /> },
    { key: 'issued', header: 'Émise', sort: 'issued_at', cell: (i) => <When iso={i.issued_at} date />, hideBelow: 'md' },
    { key: 'due', header: 'Échéance', sort: 'due_at', cell: (i) => <When iso={i.due_at} date />, hideBelow: 'md' },
    { key: 'paid', header: 'Payée', cell: (i) => <When iso={i.paid_at} date />, hideBelow: 'lg' },
  ];
}

export function paymentColumns(withCustomer = true, onRefund?: (p: Payment) => void): Column<Payment>[] {
  return [
    { key: 'date', header: 'Date', sort: 'created_at', cell: (p) => <When iso={p.created_at} /> },
    ...(withCustomer ? [{ key: 'customer', header: 'Client', cell: (p: Payment) => <CustomerLink c={p.customer} /> }] : []),
    { key: 'amount', header: 'Montant', sort: 'amount_cents', align: 'right', cell: (p) => (
      <span className="flex flex-col items-end"><Money cents={p.amount_cents} currency={p.currency} />{!!p.refunded_cents && p.status !== 'refunded' && <span className="text-xs text-stone-500">dont {money(p.refunded_cents, p.currency)} remboursés</span>}</span>
    ) },
    { key: 'status', header: 'Statut', sort: 'status', cell: (p) => (
      <span className="flex flex-col items-start gap-0.5"><Status value={p.status} />{p.failure_reason && <span className="max-w-[16rem] truncate text-xs text-red-700" title={p.failure_reason}>{p.failure_reason}</span>}</span>
    ) },
    { key: 'method', header: 'Moyen', cell: (p) => METHOD[p.method] ?? p.method, hideBelow: 'md' },
    { key: 'provider', header: 'Prestataire', cell: (p) => (
      <span className="block"><span className="block">{PROVIDER[p.provider] ?? p.provider}</span>{p.provider_ref && <span className="block max-w-[10rem] truncate font-mono text-[11px] text-stone-500" title={p.provider_ref}>{p.provider_ref}</span>}</span>
    ), hideBelow: 'lg' },
    { key: 'invoice', header: 'Facture', cell: (p) => p.invoice_id ? <Link className="text-brand-700 hover:underline" to={`/factures/${p.invoice_id}`}>Voir</Link> : '—', hideBelow: 'lg' },
    ...(onRefund ? [{ key: 'actions', header: <span className="sr-only">Actions</span>, align: 'right' as const, cell: (p: Payment) => p.status === 'succeeded' ? <button className="btn-ghost btn-sm" onClick={() => onRefund(p)}>Rembourser</button> : null }] : []),
  ];
}

export function serverColumns(withCustomer = true): Column<Server>[] {
  return [
    { key: 'name', header: 'Serveur', sort: 'name', cell: (s) => <span className="block"><span className="block font-medium">{s.name}</span><span className="block font-mono text-[11px] text-stone-500">{s.ip}</span></span> },
    ...(withCustomer ? [{ key: 'customer', header: 'Client', cell: (s: Server) => <CustomerLink c={s.customer} /> }] : []),
    { key: 'status', header: 'Statut', sort: 'status', cell: (s) => <Status value={s.status} /> },
    { key: 'region', header: 'Région', cell: (s) => s.region, hideBelow: 'md' },
    { key: 'cpu', header: 'CPU', cell: (s) => <Meter value={s.cpu_pct} label={`CPU de ${s.name}`} />, hideBelow: 'sm' },
    { key: 'mem', header: 'Mémoire', cell: (s) => <Meter value={s.mem_pct} label={`Mémoire de ${s.name}`} />, hideBelow: 'sm' },
    { key: 'disk', header: 'Disque', cell: (s) => <Meter value={s.disk_pct} label={`Disque de ${s.name}`} />, hideBelow: 'md' },
    { key: 'sites', header: 'Sites', align: 'right', sort: 'sites_count', cell: (s) => <span className="tabular">{s.sites_count}</span>, hideBelow: 'lg' },
    { key: 'versions', header: 'Agent / panneau', cell: (s) => <span className="font-mono text-xs text-stone-600">{s.agent_version ?? '—'} / {s.panel_version ?? '—'}</span>, hideBelow: 'xl' },
    { key: 'seen', header: 'Vu', sort: 'last_seen_at', cell: (s) => (
      <time dateTime={s.last_seen_at ?? undefined} title={s.last_seen_at ?? 'jamais'} className={`whitespace-nowrap text-xs ${s.status === 'offline' ? 'font-medium text-red-700' : 'text-stone-600'}`}>{ago(s.last_seen_at)}</time>
    ) },
  ];
}

/** Partial or full refund; amount typed in the payment's currency units. */
export function RefundDialog({ payment, onClose }: { payment: Payment | null; onClose: () => void }) {
  const toast = useToast();
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const p = payment;
  const cents = parseMoney(amount, p?.currency);
  const m = useMutation({
    // → { payment, refund: {status: succeeded|pending|manual}, notice|null } (CinetPay: manual refund + notice).
    mutationFn: () => post<{ refund?: { status?: string }; notice?: string | null }>(`/payments/${p!.id}/refund`, { amount_cents: cents, reason }),
    onSuccess: (r) => {
      toast(r?.notice || (r?.refund?.status === 'pending' ? 'Remboursement en cours chez le prestataire' : r?.refund?.status === 'manual' ? 'Remboursement à effectuer manuellement' : 'Remboursement effectué')); queryClient.invalidateQueries({ queryKey: ['payments'] }); queryClient.invalidateQueries({ queryKey: ['customer'] }); close(); },
  });
  const close = () => { setAmount(''); setReason(''); m.reset(); onClose(); };
  const refundable = p ? p.amount_cents - (p.refunded_cents ?? 0) : 0;
  const tooMuch = p && cents != null && cents > refundable;
  return (
    <Modal open={!!p} onClose={close} title="Rembourser un paiement">
      {p && (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
          <p className="text-sm text-stone-600">Paiement de <b>{money(p.amount_cents, p.currency)}</b> via {PROVIDER[p.provider] ?? p.provider} le <When iso={p.created_at} />. Le remboursement passe par le prestataire d'origine.</p>
          <Field label={`Montant à rembourser (${p.currency})`} htmlFor="refund-amount" hint={decimalsFor(p.currency) === 0 ? 'Sans décimales (F CFA).' : 'Ex. 10,00 — laissez le montant total pour un remboursement complet.'}>
            <div className="flex gap-2">
              <input id="refund-amount" className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required aria-invalid={!!tooMuch} />
              <button type="button" className="btn-ghost" onClick={() => setAmount(decimalsFor(p.currency) === 0 ? String(refundable / 100) : (refundable / 100).toFixed(2).replace('.', ','))}>Maximum</button>
            </div>
          </Field>
          {!!p.refunded_cents && <p className="text-xs text-stone-500">Déjà remboursé : {money(p.refunded_cents, p.currency)} — reste {money(refundable, p.currency)}.</p>}
          {tooMuch && <p className="text-sm text-red-700" role="alert">Le montant dépasse ce qui reste remboursable.</p>}
          <Field label="Motif" htmlFor="refund-reason"><textarea id="refund-reason" className="input" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} /></Field>
          <ErrorBox error={m.error} />
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost" onClick={close}>Annuler</button>
            <button className="btn-danger" disabled={m.isPending || cents == null || cents <= 0 || !!tooMuch}>{m.isPending ? 'Envoi…' : `Rembourser ${cents ? money(cents, p.currency) : ''}`}</button>
          </div>
        </form>
      )}
    </Modal>
  );
}
