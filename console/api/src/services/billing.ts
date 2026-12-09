/**
 * Billing engine. All arithmetic is in integer cents.
 *   amount per period = base + max(0, servers - included) × extra
 * Billing is in advance: at the end of a period, the next one is invoiced with the number of active servers
 * (servers reported by the customer's panel, not removed, not still provisioning).
 * Dunning: collection is attempted when the invoice is issued, then retried on the days of settings.dunning.retry_days
 * (counted from the issue date); suspend_after_days after the due date the panel becomes read-only (sites keep running).
 */
import type { Ctx } from '../context.js';
import type { Queryable } from '../db/index.js';
import { audit, type AuditActor } from '../lib/audit.js';
import type { PaymentMethod, ProviderEvent } from '../providers/types.js';
import { openAlert, resolveAlerts } from './alerts.js';
import { addEvent, statusAfterSuspension, suspendCustomer, unsuspendCustomer } from './customers.js';
import { getSettings, type Settings } from './settings.js';
import { t } from '../lib/i18n.js';

const DAY = 86_400_000;
const SYSTEM: AuditActor = { system: 'billing' };

export interface PlanPrice { base_cents: number; included_servers: number; extra_server_cents: number }

export function periodAmount(plan: PlanPrice, servers: number): number {
  return plan.base_cents + Math.max(0, servers - plan.included_servers) * plan.extra_server_cents;
}

/** Adds one month or one year in UTC, clamping to the end of a shorter month (31 Jan + 1 month = 28/29 Feb). */
export function addInterval(d: Date, interval: 'month' | 'year', anchorDay = d.getUTCDate()): Date {
  const y = d.getUTCFullYear() + (interval === 'year' ? 1 : 0);
  const m = d.getUTCMonth() + (interval === 'month' ? 1 : 0);
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(anchorDay, last), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()));
}

/**
 * Proration of a plan change inside the current period: credit for the unused part of the old amount, charge for
 * the remaining part of the new one, both rounded to the cent (half away from zero).
 */
export function prorate(oldAmount: number, newAmount: number, periodStart: Date, periodEnd: Date, now: Date) {
  const total = periodEnd.getTime() - periodStart.getTime();
  const remaining = Math.min(total, Math.max(0, periodEnd.getTime() - now.getTime()));
  if (total <= 0) return { credit_cents: 0, charge_cents: 0, net_cents: 0, remaining_ratio: 0 };
  const credit = Math.round((oldAmount * remaining) / total);
  const charge = Math.round((newAmount * remaining) / total);
  return { credit_cents: credit, charge_cents: charge, net_cents: charge - credit, remaining_ratio: remaining / total };
}

export const fmtMoney = (cents: number, currency: string) => {
  const v = (cents / 100).toLocaleString('fr-FR', { minimumFractionDigits: currency === 'XOF' ? 0 : 2, maximumFractionDigits: 2 });
  return `${v} ${currency === 'USD' ? '$ US' : currency === 'XOF' ? 'F CFA' : currency}`;
};
const fmtDay = (d: Date) => new Date(d).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });

export async function activeServers(q: Queryable, customerId: number): Promise<number> {
  return Number((await q.query(`SELECT count(*)::int AS n FROM servers WHERE customer_id=$1 AND removed_at IS NULL AND status <> 'provisioning'`, [customerId])).rows[0].n);
}

export async function creditBalance(q: Queryable, customerId: number, currency: string): Promise<number> {
  return Number((await q.query(`SELECT COALESCE(sum(amount_cents),0)::float8 AS b FROM credits WHERE customer_id=$1 AND currency=$2`, [customerId, currency])).rows[0].b);
}

async function nextNumber(q: Queryable, prefix: string, year: number): Promise<string> {
  const n = (await q.query(`INSERT INTO invoice_sequences (prefix, year, last) VALUES ($1,$2,1)
    ON CONFLICT (prefix, year) DO UPDATE SET last = invoice_sequences.last + 1 RETURNING last`, [prefix, year])).rows[0].last;
  return `${prefix}-${year}-${String(n).padStart(5, '0')}`;
}

export interface LineInput { label: string; quantity: number; unit_cents: number }

/**
 * Creates an issued invoice (status open, or paid when nothing is due after credits). The customer's credit
 * balance in the invoice currency is applied first, as a negative line.
 */
export async function createInvoice(q: Queryable, settings: Settings, input: {
  customerId: number; subscriptionId: number | null; currency: string; lines: LineInput[]; kind: 'renewal' | 'proration' | 'manual';
  periodStart?: Date | null; periodEnd?: Date | null; now: Date; applyCredits?: boolean; collectNow?: boolean;
}) {
  const lines = input.lines.filter((l) => l.quantity !== 0).map((l) => ({ ...l, total_cents: l.quantity * l.unit_cents }));
  let total = lines.reduce((s, l) => s + l.total_cents, 0);
  let applied = 0;
  if (input.applyCredits !== false && total > 0) {
    const balance = await creditBalance(q, input.customerId, input.currency);
    applied = Math.min(Math.max(0, balance), total);
    if (applied > 0) { lines.push({ label: t('Credit applied'), quantity: 1, unit_cents: -applied, total_cents: -applied }); total -= applied; }
  }
  const customer = (await q.query(`SELECT id, email, name, company, country FROM customers WHERE id=$1`, [input.customerId])).rows[0];
  const number = await nextNumber(q, settings.invoice_prefix, input.now.getUTCFullYear());
  const paid = total <= 0;
  const inv = (await q.query(
    `INSERT INTO invoices (number, customer_id, subscription_id, status, total_cents, currency, period_start, period_end, issued_at, due_at, paid_at, next_attempt_at, billing_details)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9,$10,$11,$12) RETURNING *`,
    [number, input.customerId, input.subscriptionId, paid ? 'paid' : 'open', Math.max(0, total), input.currency, input.periodStart ?? null, input.periodEnd ?? null,
      input.now, paid ? input.now : null, paid || input.collectNow === false ? null : input.now,
      JSON.stringify({ kind: input.kind, seller: settings.company, buyer: { name: customer.name, company: customer.company, email: customer.email, country: customer.country } })])).rows[0];
  let pos = 0;
  for (const l of lines) {
    await q.query(`INSERT INTO invoice_lines (invoice_id, position, label, quantity, unit_cents, total_cents) VALUES ($1,$2,$3,$4,$5,$6)`, [inv.id, pos++, l.label, l.quantity, l.unit_cents, l.total_cents]);
  }
  if (applied > 0) await q.query(`INSERT INTO credits (customer_id, amount_cents, currency, reason, invoice_id) VALUES ($1,$2,$3,$4,$5)`, [input.customerId, -applied, input.currency, t('Applied to invoice {number}', { number }), inv.id]);
  await addEvent(q, input.customerId, 'invoice.issued', t('Invoice {number} issued: {value}', { number, value: fmtMoney(Math.max(0, total), input.currency) }), { invoice_id: inv.id }, true, input.now);
  return inv;
}

/** Lines of a renewal for a plan and a server count. */
export function renewalLines(plan: PlanPrice & { name: string }, servers: number, start: Date, end: Date): LineInput[] {
  const extra = Math.max(0, servers - plan.included_servers);
  const lines: LineInput[] = [{ label: t('{name}: from {value} to {value2} ({included_servers} servers included)', { name: plan.name, value: fmtDay(start), value2: fmtDay(end), included_servers: plan.included_servers }), quantity: 1, unit_cents: plan.base_cents }];
  if (extra > 0) lines.push({ label: t('Extra servers ({servers} active servers)', { servers }), quantity: extra, unit_cents: plan.extra_server_cents });
  return lines;
}

// ---------------------------------------------------------------- payments

/** Marks an invoice paid and brings the subscription and the customer back to good standing. */
export async function settleInvoice(q: Queryable, invoiceId: number, now: Date, actor: AuditActor) {
  const inv = (await q.query(`UPDATE invoices SET status='paid', paid_at=$2, next_attempt_at=NULL WHERE id=$1 AND status IN ('open','draft','uncollectible') RETURNING *`, [invoiceId, now])).rows[0];
  if (!inv) return null;
  await resolveAlerts(q, 'payment_failed', `invoice:${inv.id}`, now);
  if (inv.subscription_id) await q.query(`UPDATE subscriptions SET status='active' WHERE id=$1 AND status IN ('past_due','trialing')`, [inv.subscription_id]);
  const c = (await q.query(`SELECT * FROM customers WHERE id=$1`, [inv.customer_id])).rows[0];
  if (c.status === 'past_due') {
    await q.query(`UPDATE customers SET status=$2 WHERE id=$1`, [c.id, await statusAfterSuspension(q, c.id, now)]);
  } else if (c.status === 'suspended' && c.suspended_by_dunning) {
    const stillOverdue = (await q.query(`SELECT 1 FROM invoices WHERE customer_id=$1 AND status='open' AND due_at < $2 LIMIT 1`, [c.id, now])).rows.length > 0;
    if (!stillOverdue) await unsuspendCustomer(q, c.id, actor, now);
  }
  await addEvent(q, inv.customer_id, 'invoice.paid', t('Invoice {number} paid', { number: inv.number }), { invoice_id: inv.id }, true, now);
  return inv;
}

export async function recordPayment(q: Queryable, p: {
  customerId: number; invoiceId: number | null; amount_cents: number; currency: string; provider: string; provider_ref: string | null;
  method: PaymentMethod; status: 'succeeded' | 'failed' | 'pending'; failure_reason?: string | null; now: Date;
}) {
  return (await q.query(
    `INSERT INTO payments (customer_id, invoice_id, amount_cents, currency, provider, provider_ref, method, status, failure_reason, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
    [p.customerId, p.invoiceId, p.amount_cents, p.currency, p.provider, p.provider_ref, p.method, p.status, p.failure_reason ?? null, p.now])).rows[0];
}

/** A failed collection: alert, subscription and customer past due (suspension comes later, by date). */
export async function paymentFailed(q: Queryable, inv: any, reason: string, now: Date) {
  const c = (await q.query(`SELECT email FROM customers WHERE id=$1`, [inv.customer_id])).rows[0];
  await openAlert(q, 'payment_failed', `invoice:${inv.id}`, 'warning', t('Payment of invoice {number} ({value}) refused: {reason}', { number: inv.number, value: c?.email ?? 'client', reason }), now);
  if (inv.subscription_id) await q.query(`UPDATE subscriptions SET status='past_due' WHERE id=$1 AND status IN ('active','trialing')`, [inv.subscription_id]);
  await q.query(`UPDATE customers SET status='past_due' WHERE id=$1 AND status IN ('active','trialing')`, [inv.customer_id]);
  await addEvent(q, inv.customer_id, 'payment.failed', t('Payment of invoice {number} refused', { number: inv.number }), { invoice_id: inv.id, reason }, true, now);
}

/** Applies a verified provider event (inside the webhook transaction). */
export async function applyProviderEvent(q: Queryable, provider: string, ev: ProviderEvent, now: Date) {
  const actor: AuditActor = { system: `webhook:${provider}` };
  if (ev.type === 'payment.succeeded' || ev.type === 'payment.failed') {
    const inv = ev.invoice_id ? (await q.query(`SELECT * FROM invoices WHERE id=$1`, [ev.invoice_id])).rows[0] : null;
    if (!inv) { await audit(q, actor, 'webhook.unmatched', null, { type: ev.type, provider_ref: ev.provider_ref }); return; }
    if (ev.type === 'payment.succeeded') {
      const dup = (await q.query(`SELECT id FROM payments WHERE provider=$1 AND provider_ref=$2 AND status <> 'failed'`, [provider, ev.provider_ref])).rows[0];
      if (dup) return;
      const pay = await recordPayment(q, { customerId: inv.customer_id, invoiceId: inv.id, amount_cents: ev.amount_cents, currency: ev.currency, provider, provider_ref: ev.provider_ref, method: ev.method, status: 'succeeded', now });
      if (ev.currency === inv.currency && ev.amount_cents >= inv.total_cents) await settleInvoice(q, inv.id, now, actor);
      else await openAlert(q, 'payment_failed', `payment:${pay.id}`, 'warning', t('Payment {provider_ref} ({value}) incomplete: less than invoice {number} ({value2})', { provider_ref: ev.provider_ref, value: fmtMoney(ev.amount_cents, ev.currency), number: inv.number, value2: fmtMoney(inv.total_cents, inv.currency) }), now);
      await audit(q, actor, 'payment.succeeded', `invoice:${inv.id}`, { payment_id: pay.id, amount_cents: ev.amount_cents, currency: ev.currency });
    } else {
      const pay = await recordPayment(q, { customerId: inv.customer_id, invoiceId: inv.id, amount_cents: ev.amount_cents, currency: ev.currency, provider, provider_ref: ev.provider_ref, method: ev.method, status: 'failed', failure_reason: ev.failure_reason, now });
      if (inv.status === 'open') await paymentFailed(q, inv, ev.failure_reason, now);
      await audit(q, actor, 'payment.failed', `invoice:${inv.id}`, { payment_id: pay.id, reason: ev.failure_reason });
    }
    return;
  }
  if (ev.type === 'payment.refunded') {
    const pay = (await q.query(`SELECT * FROM payments WHERE provider=$1 AND provider_ref=$2 AND status IN ('succeeded','refunded')`, [provider, ev.provider_ref])).rows[0];
    if (!pay) { await audit(q, actor, 'webhook.unmatched', null, { type: ev.type, provider_ref: ev.provider_ref }); return; }
    // A refund made from the console is already recorded: the provider's confirmation only matches it.
    if ((await q.query(`SELECT 1 FROM refunds WHERE payment_id=$1 AND provider_ref=$2`, [pay.id, ev.refund_ref])).rows.length) return;
    const amount = Math.min(ev.amount_cents, pay.amount_cents - pay.refunded_cents);
    if (amount <= 0) return;
    await q.query(`INSERT INTO refunds (payment_id, amount_cents, reason, provider_ref, created_at) VALUES ($1,$2,$3,$4,$5)`, [pay.id, amount, t('Refund reported by the provider'), ev.refund_ref, now]);
    await q.query(`UPDATE payments SET refunded_cents=refunded_cents+$2, status=CASE WHEN refunded_cents+$2 >= amount_cents THEN 'refunded' ELSE status END WHERE id=$1`, [pay.id, amount]);
    await audit(q, actor, 'payment.refunded', `payment:${pay.id}`, { amount_cents: amount });
  }
}

// ---------------------------------------------------------------- daily job

function nextAttemptAt(inv: { issued_at: Date }, attemptsDone: number, retryDays: number[]): Date | null {
  // attemptsDone counts the attempt at issue: after it, the next one is retry_days[0] days after issue, and so on.
  const d = retryDays[attemptsDone - 1];
  return d === undefined ? null : new Date(new Date(inv.issued_at).getTime() + d * DAY);
}

async function collect(ctx: Ctx, q: Queryable, inv: any, settings: Settings, now: Date) {
  const sub = inv.subscription_id ? (await q.query(`SELECT provider, provider_ref FROM subscriptions WHERE id=$1`, [inv.subscription_id])).rows[0] : null;
  const customer = (await q.query(`SELECT id, email, name FROM customers WHERE id=$1`, [inv.customer_id])).rows[0];
  const provider = sub ? ctx.providers[sub.provider as keyof typeof ctx.providers] : undefined;
  const attempts = inv.attempts + 1;
  await q.query(`UPDATE invoices SET attempts=$2, next_attempt_at=$3 WHERE id=$1`, [inv.id, attempts, nextAttemptAt(inv, attempts, settings.dunning.retry_days)]);
  if (!provider?.charge || !provider.configured()) {
    // No off-session charge (mobile money, merchant-of-record checkouts, manual): the customer pays from the link
    // of the reminder; the suspension date still applies.
    await addEvent(q, inv.customer_id, 'invoice.reminder', t('Payment reminder for invoice {number} (reminder {attempts})', { number: inv.number, attempts }), { invoice_id: inv.id }, true, now);
    return;
  }
  const r = await provider.charge(inv, customer, sub.provider_ref);
  if (r.status === 'pending') return;
  await recordPayment(q, { customerId: inv.customer_id, invoiceId: inv.id, amount_cents: inv.total_cents, currency: inv.currency, provider: provider.name, provider_ref: r.provider_ref, method: r.method, status: r.status, failure_reason: r.failure_reason, now });
  if (r.status === 'succeeded') await settleInvoice(q, inv.id, now, SYSTEM);
  else await paymentFailed(q, inv, r.failure_reason ?? t('Payment refused'), now);
  await audit(q, SYSTEM, `payment.${r.status}`, `invoice:${inv.id}`, { attempt: attempts });
}

export interface BillingReport { renewed: number; canceled: number; attempts: number; suspended: number }

/** Idempotent: renewals are keyed by subscription period, attempts by next_attempt_at. */
export async function runBilling(ctx: Ctx, now = ctx.now()): Promise<BillingReport> {
  const report: BillingReport = { renewed: 0, canceled: 0, attempts: 0, suspended: 0 };
  const settings = await getSettings(ctx.db);

  // 1. Period ends: cancel or renew (a missed run catches up period by period).
  const due = (await ctx.db.query(`SELECT id FROM subscriptions WHERE status <> 'canceled' AND current_period_end <= $1 ORDER BY id`, [now])).rows;
  for (const { id } of due) {
    await ctx.db.tx(async (q) => {
      for (let i = 0; i < 24; i++) {
        const s = (await q.query(`SELECT s.*, c.status AS customer_status FROM subscriptions s JOIN customers c ON c.id=s.customer_id WHERE s.id=$1 FOR UPDATE OF s`, [id])).rows[0];
        if (!s || s.status === 'canceled' || new Date(s.current_period_end) > now) return;
        const end = new Date(s.current_period_end);
        if (s.cancel_at_period_end || s.customer_status === 'closed') {
          await q.query(`UPDATE subscriptions SET status='canceled', canceled_at=$2 WHERE id=$1`, [s.id, end]);
          await addEvent(q, s.customer_id, 'subscription.canceled', t('Subscription ended at the end of the period'), { subscription_id: s.id }, true, now);
          await audit(q, SYSTEM, 'subscription.ended', `subscription:${s.id}`, {});
          report.canceled++;
          return;
        }
        const plan = (await q.query(`SELECT * FROM plans WHERE id=$1`, [s.plan_id])).rows[0];
        const servers = await activeServers(q, s.customer_id);
        const nextEnd = addInterval(end, plan.interval, new Date(s.current_period_start).getUTCDate());
        const amount = periodAmount(plan, servers);
        await createInvoice(q, settings, { customerId: s.customer_id, subscriptionId: s.id, currency: plan.currency, lines: renewalLines(plan, servers, end, nextEnd), kind: 'renewal', periodStart: end, periodEnd: nextEnd, now });
        await q.query(`UPDATE subscriptions SET current_period_start=$2, current_period_end=$3, servers_billed=$4, amount_cents=$5, currency=$6,
            status=CASE WHEN status='trialing' THEN 'active' ELSE status END WHERE id=$1`, [s.id, end, nextEnd, servers, amount, plan.currency]);
        if (s.customer_status === 'trialing') await q.query(`UPDATE customers SET status='active' WHERE id=$1 AND status='trialing'`, [s.customer_id]);
        await audit(q, SYSTEM, 'subscription.renewed', `subscription:${s.id}`, { servers, amount_cents: amount });
        report.renewed++;
      }
    });
  }

  // 2. Collection attempts (at issue, then on the retry days).
  const toCollect = (await ctx.db.query(`SELECT id FROM invoices WHERE status='open' AND next_attempt_at IS NOT NULL AND next_attempt_at <= $1 ORDER BY id`, [now])).rows;
  for (const { id } of toCollect) {
    await ctx.db.tx(async (q) => {
      const inv = (await q.query(`SELECT * FROM invoices WHERE id=$1 AND status='open' AND next_attempt_at <= $2 FOR UPDATE`, [id, now])).rows[0];
      if (!inv) return;
      await collect(ctx, q, inv, settings, now);
      report.attempts++;
    });
  }

  // 3. Suspension after suspend_after_days past the due date.
  const limit = new Date(now.getTime() - settings.dunning.suspend_after_days * DAY);
  const late = (await ctx.db.query(`SELECT DISTINCT i.customer_id FROM invoices i JOIN customers c ON c.id=i.customer_id
     WHERE i.status='open' AND i.due_at <= $1 AND c.status NOT IN ('suspended','closed')`, [limit])).rows;
  for (const { customer_id } of late) {
    await ctx.db.tx(async (q) => {
      if (await suspendCustomer(q, customer_id, t('Invoice unpaid for more than {suspend_after_days} days', { suspend_after_days: settings.dunning.suspend_after_days }), SYSTEM, true, now)) report.suspended++;
    });
  }
  return report;
}
