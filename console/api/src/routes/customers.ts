import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../context.js';
import { audit } from '../lib/audit.js';
import { HttpError, conflict, notFound, unprocessable } from '../lib/http.js';
import { limitOffset, listQuery, orderBy, page, Where } from '../lib/list.js';
import { addEvent, suspendCustomer, unsuspendCustomer } from '../services/customers.js';
import { issueLink } from '../services/impersonation.js';
import { setCustomerReadOnly } from '../services/panels.js';
import { id, params, PERM, staff } from './guard.js';
import {
  count, CUSTOMER_SQL, customerView, INVOICE_SQL, invoiceView, PAYMENT_SQL, PANEL_SQL, panelView, paymentView, SERVER_SQL, serverView, SUBSCRIPTION_SQL, subscriptionView,
} from './views.js';
import { t } from '../lib/i18n.js';

const noteView = (n: any) => ({ id: n.id, body: n.body, author: { id: n.staff_id, name: n.author }, created_at: n.created_at });
const eventView = (e: any) => ({ id: e.id, type: e.kind, message: e.message, details: e.details, visible_to_customer: e.visible_to_customer, created_at: e.created_at });
const reason = z.string().trim().min(3, t('Give a reason (at least 3 characters)')).max(500);
const CURRENCIES = ['USD', 'XOF', 'EUR'] as const;

export function registerCustomers(app: FastifyInstance, ctx: Ctx) {
  const { db } = ctx;

  async function getCustomer(cid: number) {
    const r = (await db.query(`SELECT * FROM (${CUSTOMER_SQL}) x WHERE id=$1`, [cid])).rows[0];
    if (!r) throw notFound(t('Customer'));
    return r;
  }

  app.get('/api/customers', async (req) => {
    staff(req);
    const q = listQuery.extend({ plan: z.string().max(60).optional(), country: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/).optional(), tag: z.string().max(40).optional(), currency: z.enum(CURRENCIES).optional() }).parse(req.query);
    if (q.sort === 'mrr_cents' && !q.currency) throw unprocessable(t('Sorting by MRR only makes sense in one currency: add the currency filter'), 'currency_required');
    const w = new Where();
    if (q.q) w.add(`(email ILIKE ? OR name ILIKE ? OR COALESCE(company,'') ILIKE ?)`, `%${q.q}%`, `%${q.q}%`, `%${q.q}%`);
    if (q.status) w.add(`status = ?`, q.status);
    if (q.plan) w.add(`plan_code = ?`, q.plan);
    if (q.country) w.add(`country = ?`, q.country);
    if (q.tag) w.add(`? = ANY(tags)`, q.tag);
    if (q.currency) w.add(`currency = ?`, q.currency);
    const base = `SELECT * FROM (${CUSTOMER_SQL}) x ${w.sql}`;
    const total = await count(db, base, w.params);
    const order = orderBy(q, { created_at: 'created_at', email: 'email', name: 'name', status: 'status', mrr_cents: 'mrr_cents', servers_count: 'servers_count', last_login_at: 'last_login_at', country: 'country' }, 'created_at');
    const rows = (await db.query(`${base} ${order} ${limitOffset(q, w)}`, w.params)).rows;
    return page(rows.map(customerView), total, q);
  });

  app.get('/api/customers/:id', async (req) => {
    staff(req);
    const cid = id(req);
    const c = await getCustomer(cid);
    const [sub, servers, invoices, payments, notes, events, panels, credits] = await Promise.all([
      db.query(`${SUBSCRIPTION_SQL} WHERE s.customer_id=$1 ORDER BY (s.status <> 'canceled') DESC, s.id DESC LIMIT 1`, [cid]),
      db.query(`${SERVER_SQL} WHERE s.customer_id=$1 AND s.removed_at IS NULL ORDER BY s.id`, [cid]),
      db.query(`${INVOICE_SQL} WHERE i.customer_id=$1 ORDER BY i.id DESC LIMIT 10`, [cid]),
      db.query(`${PAYMENT_SQL} WHERE p.customer_id=$1 ORDER BY p.id DESC LIMIT 10`, [cid]),
      db.query(`SELECT id, author, staff_id, body, created_at FROM customer_notes WHERE customer_id=$1 ORDER BY id DESC`, [cid]),
      db.query(`SELECT id, kind, message, details, visible_to_customer, created_at FROM customer_events WHERE customer_id=$1 ORDER BY created_at DESC, id DESC LIMIT 50`, [cid]),
      db.query(`${PANEL_SQL} WHERE p.customer_id=$1 ORDER BY p.id`, [cid]),
      db.query(`SELECT currency, sum(amount_cents)::float8 AS cents FROM credits WHERE customer_id=$1 GROUP BY currency ORDER BY currency`, [cid]),
    ]);
    return {
      ...customerView(c),
      subscription: sub.rows[0] ? subscriptionView(sub.rows[0]) : null,
      servers: servers.rows.map(serverView), invoices: invoices.rows.map(invoiceView), payments: payments.rows.map(paymentView),
      notes: notes.rows.map(noteView), events: events.rows.map(eventView), panels: panels.rows.map(panelView),
      credit_balance_cents: Number(credits.rows.find((r) => r.currency === c.currency)?.cents ?? 0),
      credit_balance: credits.rows.map((r) => ({ currency: r.currency, cents: Number(r.cents) })),
    };
  });

  app.patch('/api/customers/:id', async (req) => {
    const a = staff(req, PERM.customerWrite);
    const cid = id(req);
    const b = z.object({
      name: z.string().trim().min(1).max(200).optional(),
      company: z.string().trim().max(200).nullable().optional(),
      country: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, t('2-letter ISO country code')).nullable().optional(),
      phone: z.string().trim().regex(/^[+0-9 ().-]{4,30}$/, t('Invalid phone number')).nullable().optional(),
      tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
    }).strict().parse(req.body);
    await getCustomer(cid);
    const sets: string[] = []; const vals: unknown[] = [cid];
    for (const [k, v] of Object.entries(b)) { vals.push(k === 'tags' ? [...new Set(v as string[])] : v); sets.push(`${k}=$${vals.length}`); }
    if (sets.length) {
      await db.tx(async (q) => {
        await q.query(`UPDATE customers SET ${sets.join(', ')} WHERE id=$1`, vals);
        await audit(q, a, 'customer.update', `customer:${cid}`, { fields: Object.keys(b) });
      });
    }
    return customerView(await getCustomer(cid));
  });

  app.post('/api/customers/:id/suspend', async (req) => {
    const a = staff(req, PERM.customerWrite);
    const cid = id(req);
    const b = z.object({ reason }).parse(req.body);
    const c = await getCustomer(cid);
    if (c.status === 'closed') throw conflict(t('Account closed'), 'customer_closed');
    if (c.status === 'suspended') throw conflict(t('Account already suspended'), 'already_suspended');
    await db.tx((q) => suspendCustomer(q, cid, b.reason, a, false, ctx.now()));
    return customerView(await getCustomer(cid));
  });

  app.post('/api/customers/:id/unsuspend', async (req) => {
    const a = staff(req, PERM.customerWrite);
    const cid = id(req);
    const c = await getCustomer(cid);
    if (c.status !== 'suspended') throw conflict(t('This account is not suspended'), 'not_suspended');
    await db.tx((q) => unsuspendCustomer(q, cid, a, ctx.now()));
    return customerView(await getCustomer(cid));
  });

  app.post('/api/customers/:id/close', async (req) => {
    const a = staff(req, PERM.customerClose);
    const cid = id(req);
    const b = z.object({ reason, purge_after_days: z.number().int().min(0).max(365).default(30), confirm: z.string().trim().max(254) }).parse(req.body);
    const c = await getCustomer(cid);
    if (c.status === 'closed') throw conflict(t('Account already closed'), 'customer_closed');
    if (b.confirm.toLowerCase() !== String(c.email).toLowerCase()) throw unprocessable(t('To confirm, type the customer\'s e-mail address exactly'), 'confirmation_mismatch');
    const now = ctx.now();
    const purge = new Date(now.getTime() + b.purge_after_days * 86_400_000);
    await db.tx(async (q) => {
      await q.query(`UPDATE customers SET status='closed', closed_at=$2, close_reason=$3, purge_after=$4 WHERE id=$1`, [cid, now, b.reason, purge]);
      await q.query(`UPDATE subscriptions SET status='canceled', canceled_at=$2, cancel_reason=$3 WHERE customer_id=$1 AND status <> 'canceled'`, [cid, now, t('Account closed: {reason}', { reason: b.reason })]);
      await q.query(`UPDATE invoices SET next_attempt_at=NULL WHERE customer_id=$1 AND status='open'`, [cid]);
      await setCustomerReadOnly(q, cid, true);
      await addEvent(q, cid, 'closed', t('Account closed; data deleted after {value}', { value: purge.toISOString().slice(0, 10) }), { reason: b.reason }, true, now);
      await audit(q, a, 'customer.close', `customer:${cid}`, { reason: b.reason, purge_after_days: b.purge_after_days });
    });
    return customerView(await getCustomer(cid));
  });

  app.post('/api/customers/:id/impersonate', async (req) => {
    const a = staff(req, PERM.impersonate);
    const cid = id(req);
    const b = z.object({ reason }).parse(req.body);
    const c = await getCustomer(cid);
    if (c.status === 'closed') throw conflict(t('Account closed'), 'customer_closed');
    const panel = (await db.query(`SELECT id, url FROM panels WHERE customer_id=$1 AND status NOT IN ('provisioning','error') ORDER BY id LIMIT 1`, [cid])).rows[0];
    if (!panel) throw conflict(t('This customer has no panel in service'), 'no_panel');
    const now = ctx.now();
    return db.tx(async (q) => {
      const link = await issueLink(q, ctx.cfg.appKey, { customerId: cid, panel, staff: a, reason: b.reason, now });
      // Shown to the customer in their panel's activity.
      await addEvent(q, cid, 'impersonation', t('{name} (Navirack Cloud team) opened a session on your account', { name: a.name }), { staff: a.name, reason: b.reason }, true, now);
      await audit(q, a, 'customer.impersonate', `customer:${cid}`, { reason: b.reason, panel_id: panel.id });
      return link;
    });
  });

  // ---------------------------------------------------------------- notes
  app.post('/api/customers/:id/notes', async (req, reply) => {
    const a = staff(req, PERM.notes);
    const cid = id(req);
    const b = z.object({ body: z.string().trim().min(1).max(5000) }).parse(req.body);
    await getCustomer(cid);
    const note = await db.tx(async (q) => {
      const n = (await q.query(`INSERT INTO customer_notes (customer_id, staff_id, author, body) VALUES ($1,$2,$3,$4) RETURNING id, author, staff_id, body, created_at`, [cid, a.id, a.name, b.body])).rows[0];
      await audit(q, a, 'customer.note_add', `customer:${cid}`, { note_id: n.id });
      return n;
    });
    return reply.code(201).send(noteView(note));
  });

  app.delete('/api/customers/:id/notes/:noteId', async (req, reply) => {
    const a = staff(req, PERM.notes);
    const p = params(req, { id: z.coerce.number().int().positive(), noteId: z.coerce.number().int().positive() });
    const n = (await db.query(`SELECT id, staff_id FROM customer_notes WHERE id=$1 AND customer_id=$2`, [p.noteId, p.id])).rows[0];
    if (!n) throw notFound('Note');
    // Support staff delete their own notes; owner and admin any note.
    if (a.role === 'support' && n.staff_id !== a.id) throw new HttpError(403, t('You can only delete your own notes'), 'forbidden');
    await db.tx(async (q) => {
      await q.query(`DELETE FROM customer_notes WHERE id=$1`, [n.id]);
      await audit(q, a, 'customer.note_delete', `customer:${p.id}`, { note_id: n.id });
    });
    return reply.code(204).send();
  });

  // ---------------------------------------------------------------- credits
  app.post('/api/customers/:id/credit', async (req, reply) => {
    const a = staff(req, PERM.credit);
    const cid = id(req);
    const b = z.object({ amount_cents: z.number().int().min(1).max(100_000_000), currency: z.enum(CURRENCIES), reason }).parse(req.body);
    await getCustomer(cid);
    const row = await db.tx(async (q) => {
      const r = (await q.query(`INSERT INTO credits (customer_id, amount_cents, currency, reason, staff_id, created_at) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`, [cid, b.amount_cents, b.currency, b.reason, a.id, ctx.now()])).rows[0];
      await addEvent(q, cid, 'credit', t('Credit granted'), { amount_cents: b.amount_cents, currency: b.currency }, true, ctx.now());
      await audit(q, a, 'customer.credit', `customer:${cid}`, { amount_cents: b.amount_cents, currency: b.currency, reason: b.reason });
      return r;
    });
    const balance = Number((await db.query(`SELECT COALESCE(sum(amount_cents),0)::float8 AS b FROM credits WHERE customer_id=$1 AND currency=$2`, [cid, b.currency])).rows[0].b);
    return reply.code(201).send({ id: row.id, amount_cents: row.amount_cents, currency: row.currency, reason: row.reason, created_at: row.created_at, balance_cents: balance });
  });
}
