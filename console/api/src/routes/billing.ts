import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../context.js';
import { audit } from '../lib/audit.js';
import { HttpError, conflict, notFound, unprocessable } from '../lib/http.js';
import { limitOffset, listQuery, orderBy, page, Where } from '../lib/list.js';
import { ProviderError, REAL_PROVIDERS, type ProviderName } from '../providers/types.js';
import { activeServers, addInterval, createInvoice, fmtMoney, periodAmount, prorate, recordPayment, renewalLines, settleInvoice } from '../services/billing.js';
import { addEvent, statusAfterSuspension } from '../services/customers.js';
import { invoicePdf } from '../services/pdf.js';
import { getSettings } from '../services/settings.js';
import { id, PERM, staff } from './guard.js';
import { count, INVOICE_SQL, invoiceView, PAYMENT_SQL, paymentView, planView, SUBSCRIPTION_SQL, subscriptionView } from './views.js';
import { t } from '../lib/i18n.js';

const CURRENCIES = ['USD', 'XOF', 'EUR'] as const;
const reason = z.string().trim().min(3, t('Give a reason (at least 3 characters)')).max(500);
const dateQ = z.iso.datetime({ offset: true }).or(z.iso.date()).optional();

export function registerBilling(app: FastifyInstance, ctx: Ctx) {
  const { db } = ctx;

  // ---------------------------------------------------------------- plans
  const planBody = z.object({
    code: z.string().trim().regex(/^[a-z0-9][a-z0-9-]{1,40}$/, t('Code: lower case, digits and hyphens')),
    name: z.string().trim().min(1).max(100),
    base_cents: z.number().int().min(0).max(100_000_000),
    included_servers: z.number().int().min(0).max(10_000),
    extra_server_cents: z.number().int().min(0).max(100_000_000),
    currency: z.enum(CURRENCIES).default('USD'),
    interval: z.enum(['month', 'year']).default('month'),
    active: z.boolean().default(true),
    edition: z.enum(['cloud', 'hosting']).default('cloud'),
  });

  app.get('/api/plans', async (req) => {
    staff(req);
    return (await db.query(`SELECT * FROM plans ORDER BY active DESC, id`)).rows.map(planView);
  });

  app.post('/api/plans', async (req, reply) => {
    const a = staff(req, PERM.plans);
    const b = planBody.parse(req.body);
    if ((await db.query(`SELECT 1 FROM plans WHERE code=$1`, [b.code])).rows.length) throw conflict(t('This plan code already exists'));
    const p = await db.tx(async (q) => {
      const r = (await q.query(`INSERT INTO plans (code, name, base_cents, included_servers, extra_server_cents, currency, interval, active, edition)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`, [b.code, b.name, b.base_cents, b.included_servers, b.extra_server_cents, b.currency, b.interval, b.active, b.edition])).rows[0];
      await audit(q, a, 'plan.create', `plan:${r.id}`, b);
      return r;
    });
    return reply.code(201).send(planView(p));
  });

  app.patch('/api/plans/:id', async (req) => {
    const a = staff(req, PERM.plans);
    const pid = id(req);
    // The code identifies a plan for good; currency and interval of a plan in use cannot change.
    const b = planBody.omit({ code: true }).partial().strict().parse(req.body);
    const p = (await db.query(`SELECT * FROM plans WHERE id=$1`, [pid])).rows[0];
    if (!p) throw notFound('Plan');
    const inUse = (await db.query(`SELECT 1 FROM subscriptions WHERE plan_id=$1 AND status <> 'canceled' LIMIT 1`, [pid])).rows.length > 0;
    if (inUse && ((b.currency && b.currency !== p.currency) || (b.interval && b.interval !== p.interval))) throw conflict(t('Plan used by subscriptions: currency and billing period cannot change'), 'plan_in_use');
    const sets: string[] = []; const vals: unknown[] = [pid];
    for (const [k, v] of Object.entries(b)) { vals.push(v); sets.push(`${k}=$${vals.length}`); }
    const r = sets.length ? await db.tx(async (q) => {
      const row = (await q.query(`UPDATE plans SET ${sets.join(', ')} WHERE id=$1 RETURNING *`, vals)).rows[0];
      await audit(q, a, 'plan.update', `plan:${pid}`, b);
      return row;
    }) : p;
    return planView(r);
  });

  // ---------------------------------------------------------------- subscriptions
  async function getSub(sid: number) {
    const s = (await db.query(`${SUBSCRIPTION_SQL} WHERE s.id=$1`, [sid])).rows[0];
    if (!s) throw notFound(t('Subscription'));
    return s;
  }

  app.get('/api/subscriptions', async (req) => {
    staff(req);
    const q = listQuery.extend({ customer_id: z.coerce.number().int().positive().optional(), plan: z.string().max(60).optional(), provider: z.string().max(20).optional() }).parse(req.query);
    const w = new Where();
    if (q.q) w.add(`(c.email ILIKE ? OR c.name ILIKE ?)`, `%${q.q}%`, `%${q.q}%`);
    if (q.status) w.add(`s.status = ?`, q.status);
    if (q.customer_id) w.add(`s.customer_id = ?`, q.customer_id);
    if (q.plan) w.add(`p.code = ?`, q.plan);
    if (q.provider) w.add(`s.provider = ?`, q.provider);
    const base = `${SUBSCRIPTION_SQL} ${w.sql}`;
    const total = await count(db, base, w.params);
    const order = orderBy(q, { created_at: 's.created_at', amount_cents: 's.amount_cents', current_period_end: 's.current_period_end', status: 's.status', id: 's.id' }, 'created_at').replace(', id DESC', ', s.id DESC');
    return page((await db.query(`${base} ${order} ${limitOffset(q, w)}`, w.params)).rows.map(subscriptionView), total, q);
  });

  app.post('/api/subscriptions/:id/change-plan', async (req) => {
    const a = staff(req, PERM.subscriptions);
    const sid = id(req);
    const b = z.object({ plan_id: z.number().int().positive(), prorate: z.boolean().default(true), preview: z.boolean().default(false) }).parse(req.body);
    if ((req.query as any)?.preview === '1') b.preview = true;
    const now = ctx.now();
    const settings = await getSettings(db);
    const result = await db.tx(async (q) => {
      const s = (await q.query(`SELECT * FROM subscriptions WHERE id=$1 FOR UPDATE`, [sid])).rows[0];
      if (!s) throw notFound(t('Subscription'));
      if (s.status === 'canceled') throw conflict(t('Subscription cancelled'), 'subscription_canceled');
      if (s.plan_id === b.plan_id) throw conflict(t('The subscription is already on this plan'), 'same_plan');
      const oldPlan = (await q.query(`SELECT * FROM plans WHERE id=$1`, [s.plan_id])).rows[0];
      const plan = (await q.query(`SELECT * FROM plans WHERE id=$1`, [b.plan_id])).rows[0];
      if (!plan) throw notFound('Plan');
      if (!plan.active) throw unprocessable(t('This plan is no longer offered'), 'plan_inactive');
      if (b.prorate && plan.currency !== s.currency && s.status !== 'trialing') throw unprocessable(t('Proration is impossible between two currencies: change without prorating'), 'currency_mismatch');
      const servers = await activeServers(q, s.customer_id);
      const newAmount = periodAmount(plan, servers);
      let start = new Date(s.current_period_start), end = new Date(s.current_period_end);
      let proration = { credit_cents: 0, charge_cents: 0, net_cents: 0, invoice_id: null as number | null, credit_id: null as number | null };
      if (b.prorate && s.status !== 'trialing') {
        const intervalChange = plan.interval !== oldPlan.interval;
        const p = prorate(s.amount_cents, newAmount, start, end, now);
        // A change of periodicity starts a new period now: the new plan is charged in full.
        const charge = intervalChange ? newAmount : p.charge_cents;
        if (intervalChange) { start = now; end = addInterval(now, plan.interval); }
        proration = { ...proration, credit_cents: p.credit_cents, charge_cents: charge, net_cents: charge - p.credit_cents };
      }
      if (b.preview) return { ...proration, preview: true, new_amount_cents: newAmount, currency: plan.currency, servers, period_start: start, period_end: end };
      if (b.prorate && s.status !== 'trialing') {
        const p = { credit_cents: proration.credit_cents };
        const charge = proration.charge_cents;
        if (proration.net_cents > 0) {
          const inv = await createInvoice(q, settings, {
            customerId: s.customer_id, subscriptionId: s.id, currency: plan.currency, kind: 'proration', periodStart: now, periodEnd: end, now,
            lines: [
              { label: t('{name}: prorated until {value}', { name: plan.name, value: end.toISOString().slice(0, 10) }), quantity: 1, unit_cents: charge },
              { label: t('Prorated credit: {name}', { name: oldPlan.name }), quantity: 1, unit_cents: -p.credit_cents },
            ],
          });
          proration.invoice_id = inv.id;
        } else if (proration.net_cents < 0) {
          const cr = (await q.query(`INSERT INTO credits (customer_id, amount_cents, currency, reason, staff_id, created_at) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
            [s.customer_id, -proration.net_cents, plan.currency, t('Proration: change from {name} to {name2}', { name: oldPlan.name, name2: plan.name }), a.id, now])).rows[0];
          proration.credit_id = cr.id;
        }
      }
      await q.query(`UPDATE subscriptions SET plan_id=$2, amount_cents=$3, currency=$4, servers_billed=$5, current_period_start=$6, current_period_end=$7 WHERE id=$1`,
        [s.id, plan.id, newAmount, plan.currency, servers, start, end]);
      await addEvent(q, s.customer_id, 'subscription.plan_changed', t('Plan changed: {name} → {name2}', { name: oldPlan.name, name2: plan.name }), { from: oldPlan.code, to: plan.code }, true, now);
      await audit(q, a, 'subscription.change_plan', `subscription:${s.id}`, { from: oldPlan.code, to: plan.code, prorate: b.prorate, ...proration });
      return { ...proration, preview: false, new_amount_cents: newAmount, currency: plan.currency, servers, period_start: start, period_end: end };
    });
    return { subscription: subscriptionView(await getSub(sid)), proration: result };
  });

  app.post('/api/subscriptions/:id/cancel', async (req) => {
    // Immediate cancellation is a destructive billing action: the role is checked before the body.
    const a = staff(req, (req.body as any)?.at_period_end === false ? PERM.cancelNow : PERM.subscriptions);
    const b = z.object({ at_period_end: z.boolean().default(true), reason }).parse(req.body);
    const sid = id(req);
    const s = await getSub(sid);
    if (s.status === 'canceled') throw conflict(t('Subscription already cancelled'), 'subscription_canceled');
    const now = ctx.now();
    await db.tx(async (q) => {
      if (b.at_period_end) await q.query(`UPDATE subscriptions SET cancel_at_period_end=TRUE, cancel_reason=$2 WHERE id=$1`, [sid, b.reason]);
      else await q.query(`UPDATE subscriptions SET status='canceled', canceled_at=$2, cancel_reason=$3, cancel_at_period_end=FALSE WHERE id=$1`, [sid, now, b.reason]);
      await addEvent(q, s.customer_id, 'subscription.cancel', b.at_period_end ? t('Cancellation scheduled at the end of the period') : t('Subscription cancelled'), { reason: b.reason }, true, now);
      await audit(q, a, 'subscription.cancel', `subscription:${sid}`, { at_period_end: b.at_period_end, reason: b.reason });
    });
    return subscriptionView(await getSub(sid));
  });

  app.post('/api/subscriptions/:id/resume', async (req) => {
    const a = staff(req, PERM.subscriptions);
    const sid = id(req);
    const s = await getSub(sid);
    const now = ctx.now();
    const cust = (await db.query(`SELECT status FROM customers WHERE id=$1`, [s.customer_id])).rows[0];
    if (cust.status === 'closed') throw conflict(t('Account closed'), 'customer_closed');
    if (s.status !== 'canceled' && !s.cancel_at_period_end) throw conflict(t('This subscription is not cancelled'), 'not_canceled');
    const settings = await getSettings(db);
    await db.tx(async (q) => {
      if (s.status !== 'canceled') {
        await q.query(`UPDATE subscriptions SET cancel_at_period_end=FALSE, cancel_reason=NULL WHERE id=$1`, [sid]);
      } else if (new Date(s.current_period_end) > now) {
        const st = await statusAfterSuspension(q, s.customer_id, now);
        await q.query(`UPDATE subscriptions SET status=$2, canceled_at=NULL, cancel_reason=NULL, cancel_at_period_end=FALSE WHERE id=$1`, [sid, st === 'past_due' ? 'past_due' : 'active']);
      } else {
        // The paid period is over: a new one starts now, invoiced in advance.
        const plan = s.plan_json;
        const servers = await activeServers(q, s.customer_id);
        const end = addInterval(now, plan.interval);
        await createInvoice(q, settings, { customerId: s.customer_id, subscriptionId: sid, currency: plan.currency, lines: renewalLines(plan, servers, now, end), kind: 'renewal', periodStart: now, periodEnd: end, now });
        await q.query(`UPDATE subscriptions SET status='active', canceled_at=NULL, cancel_reason=NULL, cancel_at_period_end=FALSE, current_period_start=$2, current_period_end=$3, servers_billed=$4, amount_cents=$5 WHERE id=$1`,
          [sid, now, end, servers, periodAmount(plan, servers)]);
      }
      await addEvent(q, s.customer_id, 'subscription.resume', t('Subscription resumed'), {}, true, now);
      await audit(q, a, 'subscription.resume', `subscription:${sid}`);
    });
    return subscriptionView(await getSub(sid));
  });

  // ---------------------------------------------------------------- invoices
  async function getInvoice(iid: number) {
    const i = (await db.query(`${INVOICE_SQL} WHERE i.id=$1`, [iid])).rows[0];
    if (!i) throw notFound(t('Invoice'));
    return i;
  }

  app.get('/api/invoices', async (req) => {
    staff(req);
    const q = listQuery.extend({ customer_id: z.coerce.number().int().positive().optional(), currency: z.enum(CURRENCIES).optional(), from: dateQ, to: dateQ }).parse(req.query);
    const w = new Where();
    if (q.q) w.add(`(i.number ILIKE ? OR c.email ILIKE ? OR c.name ILIKE ?)`, `%${q.q}%`, `%${q.q}%`, `%${q.q}%`);
    if (q.status) w.add(`i.status = ?`, q.status);
    if (q.customer_id) w.add(`i.customer_id = ?`, q.customer_id);
    if (q.currency) w.add(`i.currency = ?`, q.currency);
    if (q.from) w.add(`i.issued_at >= ?`, q.from);
    if (q.to) w.add(`i.issued_at <= ?`, q.to);
    const base = `${INVOICE_SQL} ${w.sql}`;
    const total = await count(db, base, w.params);
    const order = orderBy(q, { issued_at: 'i.issued_at', total_cents: 'i.total_cents', number: 'i.number', due_at: 'i.due_at', status: 'i.status' }, 'issued_at').replace(', id DESC', ', i.id DESC');
    return page((await db.query(`${base} ${order} ${limitOffset(q, w)}`, w.params)).rows.map(invoiceView), total, q);
  });

  app.get('/api/invoices/:id', async (req) => {
    staff(req);
    return invoiceView(await getInvoice(id(req)));
  });

  app.get('/api/invoices/:id/pdf', async (req, reply) => {
    staff(req);
    const i = await getInvoice(id(req));
    const d = i.billing_details ?? {};
    const settings = await getSettings(db);
    const pdf = invoicePdf({
      number: i.number, status: i.status, issued_at: i.issued_at, due_at: i.due_at, paid_at: i.paid_at, currency: i.currency, total_cents: i.total_cents,
      period_start: i.period_start, period_end: i.period_end,
      // Seller and buyer as they were when the invoice was issued.
      seller: d.seller ?? settings.company, buyer: d.buyer ?? { name: i.c_name, company: null, email: i.c_email, country: null },
      lines: typeof i.lines === 'string' ? JSON.parse(i.lines) : i.lines,
    });
    return reply.header('content-type', 'application/pdf').header('content-disposition', `inline; filename="facture-${i.number}.pdf"`).header('cache-control', 'private, no-store').send(pdf);
  });

  app.post('/api/invoices/:id/void', async (req) => {
    const a = staff(req, PERM.invoiceWrite);
    const iid = id(req);
    const b = z.object({ reason: reason.optional() }).parse(req.body ?? {});
    const i = await getInvoice(iid);
    if (!['open', 'draft', 'uncollectible'].includes(i.status)) throw conflict(i.status === 'paid' ? t('Paid invoice: refund the payment instead of voiding') : t('Invoice already voided'), 'invalid_status');
    const now = ctx.now();
    await db.tx(async (q) => {
      await q.query(`UPDATE invoices SET status='void', voided_at=$2, next_attempt_at=NULL WHERE id=$1`, [iid, now]);
      // Credits applied to it go back to the balance.
      await q.query(`INSERT INTO credits (customer_id, amount_cents, currency, reason, invoice_id, staff_id, created_at)
        SELECT customer_id, -amount_cents, currency, $2, invoice_id, $3, $4 FROM credits WHERE invoice_id=$1 AND amount_cents < 0`, [iid, t('Invoice {number} cancelled', { number: i.number }), a.id, now]);
      await q.query(`UPDATE alerts SET resolved_at=$2 WHERE kind='payment_failed' AND target=$1 AND resolved_at IS NULL`, [`invoice:${iid}`, now]);
      const st = await statusAfterSuspension(q, i.customer_id, now);
      await q.query(`UPDATE customers SET status=$2 WHERE id=$1 AND status='past_due'`, [i.customer_id, st]);
      await addEvent(q, i.customer_id, 'invoice.void', t('Invoice {number} voided', { number: i.number }), { invoice_id: iid }, true, now);
      await audit(q, a, 'invoice.void', `invoice:${iid}`, { reason: b.reason ?? null });
    });
    return invoiceView(await getInvoice(iid));
  });

  app.post('/api/invoices/:id/mark-paid', async (req) => {
    const a = staff(req, PERM.invoiceWrite);
    const iid = id(req);
    const b = z.object({ method: z.enum(['card', 'mobile_money', 'bank', 'manual']), reference: z.string().trim().min(1).max(200) }).parse(req.body);
    const i = await getInvoice(iid);
    if (!['open', 'draft', 'uncollectible'].includes(i.status)) throw conflict(i.status === 'paid' ? t('Invoice already paid') : t('Invoice voided'), 'invalid_status');
    const now = ctx.now();
    await db.tx(async (q) => {
      const p = await recordPayment(q, { customerId: i.customer_id, invoiceId: iid, amount_cents: i.total_cents, currency: i.currency, provider: 'manual', provider_ref: b.reference, method: b.method, status: 'succeeded', now });
      await settleInvoice(q, iid, now, a);
      await audit(q, a, 'invoice.mark_paid', `invoice:${iid}`, { payment_id: p.id, method: b.method, reference: b.reference });
    });
    return invoiceView(await getInvoice(iid));
  });

  app.post('/api/invoices/:id/checkout', async (req) => {
    const a = staff(req, PERM.invoiceWrite);
    const iid = id(req);
    const b = z.object({ provider: z.enum([...REAL_PROVIDERS, 'fake']) }).parse(req.body);
    const i = await getInvoice(iid);
    if (i.status !== 'open') throw conflict(t('Only an open invoice can get a payment link'), 'invalid_status');
    const provider = ctx.providers[b.provider as ProviderName];
    const settings = await getSettings(db);
    const enabled = b.provider === 'fake' ? !!provider : settings.providers[b.provider as (typeof REAL_PROVIDERS)[number]].enabled;
    if (!provider || !enabled || !provider.configured()) throw unprocessable(t('This payment provider is not enabled'), 'provider_disabled');
    if (!provider.currencies.includes(i.currency)) throw unprocessable(t('This provider does not accept the {currency} currency', { currency: i.currency }), 'currency_unsupported');
    const c = (await db.query(`SELECT id, email, name, country, phone FROM customers WHERE id=$1`, [i.customer_id])).rows[0];
    const base = ctx.cfg.publicUrl;
    try {
      const r = await provider.createCheckout({ invoice: { id: i.id, number: i.number, total_cents: i.total_cents, currency: i.currency }, customer: c,
        successUrl: `${base}/paiement/merci?facture=${encodeURIComponent(i.number)}`, cancelUrl: `${base}/paiement/annule`, notifyUrl: `${base}/api/webhooks/${b.provider}` });
      await audit(db, a, 'invoice.checkout', `invoice:${iid}`, { provider: b.provider, provider_ref: r.provider_ref });
      return { url: r.url, provider: b.provider, provider_ref: r.provider_ref };
    } catch (e) {
      if (e instanceof ProviderError) throw new HttpError(422, e.message, 'provider_error');
      throw e;
    }
  });

  // ---------------------------------------------------------------- payments
  app.get('/api/payments', async (req) => {
    staff(req);
    const q = listQuery.extend({ customer_id: z.coerce.number().int().positive().optional(), provider: z.string().max(20).optional(), method: z.string().max(20).optional(), currency: z.enum(CURRENCIES).optional(), invoice_id: z.coerce.number().int().positive().optional() }).parse(req.query);
    const w = new Where();
    if (q.q) w.add(`(p.provider_ref ILIKE ? OR c.email ILIKE ? OR c.name ILIKE ?)`, `%${q.q}%`, `%${q.q}%`, `%${q.q}%`);
    if (q.status) w.add(`p.status = ?`, q.status);
    if (q.customer_id) w.add(`p.customer_id = ?`, q.customer_id);
    if (q.provider) w.add(`p.provider = ?`, q.provider);
    if (q.method) w.add(`p.method = ?`, q.method);
    if (q.currency) w.add(`p.currency = ?`, q.currency);
    if (q.invoice_id) w.add(`p.invoice_id = ?`, q.invoice_id);
    const base = `${PAYMENT_SQL} ${w.sql}`;
    const total = await count(db, base, w.params);
    const order = orderBy(q, { created_at: 'p.created_at', amount_cents: 'p.amount_cents', status: 'p.status' }, 'created_at').replace(', id DESC', ', p.id DESC');
    return page((await db.query(`${base} ${order} ${limitOffset(q, w)}`, w.params)).rows.map(paymentView), total, q);
  });

  app.post('/api/payments/:id/refund', async (req) => {
    const a = staff(req, PERM.refund);
    const pid = id(req);
    const b = z.object({ amount_cents: z.number().int().min(1).max(100_000_000), reason }).parse(req.body);
    const p = (await db.query(`SELECT * FROM payments WHERE id=$1`, [pid])).rows[0];
    if (!p) throw notFound(t('Payment'));
    if (p.status !== 'succeeded') throw conflict(t('Only a successful payment can be refunded'), 'invalid_status');
    const left = p.amount_cents - p.refunded_cents;
    if (b.amount_cents > left) throw unprocessable(t('At most {value} can still be refunded', { value: fmtMoney(left, p.currency) }), 'amount_too_high');
    let result: { provider_ref: string | null; status: 'succeeded' | 'pending' | 'manual' } = { provider_ref: null, status: 'manual' };
    if (p.provider !== 'manual') {
      const provider = ctx.providers[p.provider as ProviderName];
      if (!provider || !provider.configured()) throw unprocessable(t('Provider of this payment not configured: refund impossible from the console'), 'provider_disabled');
      try { result = await provider.refund(p, b.amount_cents, b.reason); } catch (e) {
        if (e instanceof ProviderError) throw new HttpError(422, e.message, 'provider_error');
        throw e;
      }
    }
    const now = ctx.now();
    const refund = await db.tx(async (q) => {
      const r = (await q.query(`INSERT INTO refunds (payment_id, amount_cents, reason, provider_ref, staff_id, created_at) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`, [pid, b.amount_cents, b.reason, result.provider_ref, a.id, now])).rows[0];
      await q.query(`UPDATE payments SET refunded_cents=refunded_cents+$2, status=CASE WHEN refunded_cents+$2 >= amount_cents THEN 'refunded' ELSE status END WHERE id=$1`, [pid, b.amount_cents]);
      await addEvent(q, p.customer_id, 'payment.refund', t('Refund of {value}', { value: fmtMoney(b.amount_cents, p.currency) }), { payment_id: pid }, true, now);
      await audit(q, a, 'payment.refund', `payment:${pid}`, { amount_cents: b.amount_cents, reason: b.reason, provider_status: result.status });
      return r;
    });
    const pay = (await db.query(`${PAYMENT_SQL} WHERE p.id=$1`, [pid])).rows[0];
    return {
      payment: paymentView(pay), refund: { id: refund.id, amount_cents: refund.amount_cents, provider_ref: refund.provider_ref, status: result.status },
      notice: result.status === 'manual' && p.provider !== 'manual' ? t('This provider has no refund API: refund from its dashboard. It is recorded in the console.') : null,
    };
  });

}
