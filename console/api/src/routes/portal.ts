/**
 * Customer portal API (/api/portal/*): self-service sign-up, sign-in by e-mail code, account, servers and invoices.
 * Authenticated with the customer session cookie (nvc_session) and its own CSRF value; staff sessions are never
 * accepted here, and customer sessions never open a staff route.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../context.js';
import { audit } from '../lib/audit.js';
import { HttpError, conflict, notFound, unprocessable } from '../lib/http.js';
import { t } from '../lib/i18n.js';
import { ProviderError, REAL_PROVIDERS, type ProviderName } from '../providers/types.js';
import { throttle } from '../services/auth.js';
import { periodAmount } from '../services/billing.js';
import { addEvent } from '../services/customers.js';
import { issuePanelToken } from '../services/panels.js';
import { invoicePdf } from '../services/pdf.js';
import {
  createPortalSession, destroyPortalSession, PORTAL_COOKIE, PORTAL_SESSION_DAYS, requestPortalCode, verifyPortalCode, type PortalSession,
} from '../services/portal-auth.js';
import { getSettings } from '../services/settings.js';
import { idParam } from './guard.js';
import { INVOICE_SQL, invoiceView, planView, SERVER_SQL, serverView } from './views.js';

declare module 'fastify' {
  interface FastifyRequest {
    portal: PortalSession | null;
    portalToken: string | null;
  }
}

/** Panels (connected installations) a customer may create. */
export const MAX_PANELS_PER_CUSTOMER = 20;
export const SIGNUPS_PER_IP_HOUR = 5;

const email = z.string().trim().toLowerCase().email().max(254);
const country = z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, t('Country: 2-letter code (CI, SN, FR…)'));
const optionalText = (max: number) => z.string().trim().max(max).transform((v) => v || null).nullable().optional();

export function setPortalCookie(reply: FastifyReply, token: string, secure: boolean) {
  reply.setCookie(PORTAL_COOKIE, token, { path: '/', httpOnly: true, sameSite: 'lax', secure, maxAge: PORTAL_SESSION_DAYS * 86400 });
}
export function clearPortalCookie(reply: FastifyReply, secure: boolean) {
  reply.clearCookie(PORTAL_COOKIE, { path: '/', httpOnly: true, sameSite: 'lax', secure });
}

/** The signed-in customer's id, or 401. */
function customerId(req: FastifyRequest): number {
  if (!req.portal) throw new HttpError(401, t('Not signed in'), 'unauthenticated');
  return req.portal.customerId;
}

/** Address of the marketing site, which serves install.sh (SITE_URL, or derived from the console address). */
export function siteUrl(ctx: Ctx): string {
  if (ctx.cfg.siteUrl) return ctx.cfg.siteUrl;
  const u = new URL(ctx.cfg.publicUrl);
  u.hostname = u.hostname.replace(/^console[.-]/, '');
  return u.origin;
}

export function installCommand(ctx: Ctx, token: string) {
  return `curl -fsSL ${siteUrl(ctx)}/install.sh | sudo NAVIRACK_CLOUD_URL=${ctx.cfg.publicUrl} NAVIRACK_CLOUD_TOKEN=${token} bash`;
}

export function registerPortal(app: FastifyInstance, ctx: Ctx) {
  const { db, cfg } = ctx;
  const loginUrl = `${cfg.publicUrl}/login`;

  async function meBody(cid: number, csrf: string) {
    const c = (await db.query(`SELECT * FROM customers WHERE id=$1`, [cid])).rows[0];
    const sub = (await db.query(`SELECT s.*, row_to_json(p.*) AS plan_json FROM subscriptions s JOIN plans p ON p.id=s.plan_id
      WHERE s.customer_id=$1 AND s.status <> 'canceled' ORDER BY s.id DESC LIMIT 1`, [cid])).rows[0];
    const servers = Number((await db.query(`SELECT count(*)::int AS n FROM servers WHERE customer_id=$1 AND removed_at IS NULL`, [cid])).rows[0].n);
    const open = (await db.query(`SELECT count(*)::int AS n, COALESCE(sum(total_cents),0)::int AS cents, min(currency) AS currency FROM invoices WHERE customer_id=$1 AND status='open'`, [cid])).rows[0];
    return {
      customer: { id: c.id, email: c.email, name: c.name, company: c.company, country: c.country, phone: c.phone, status: c.status, created_at: c.created_at, suspend_reason: c.suspend_reason },
      subscription: sub ? {
        id: sub.id, status: sub.status, plan: planView(sub.plan_json), servers_billed: sub.servers_billed, amount_cents: sub.amount_cents, currency: sub.currency,
        current_period_start: sub.current_period_start, current_period_end: sub.current_period_end, cancel_at_period_end: sub.cancel_at_period_end,
        // What the next period would cost with the servers connected now.
        next_amount_cents: periodAmount(sub.plan_json, servers),
      } : null,
      servers_count: servers,
      open_invoices: { count: Number(open.n), cents: Number(open.cents), currency: open.currency },
      csrf,
    };
  }

  async function openSession(req: FastifyRequest, reply: FastifyReply, cid: number) {
    if (req.portalToken) await destroyPortalSession(db, req.portalToken);
    const s = await createPortalSession(db, cid, req.ip, (req.headers['user-agent'] as string | undefined) ?? null);
    setPortalCookie(reply, s.token, cfg.cookieSecure);
    return meBody(cid, s.csrf);
  }

  // ---------------------------------------------------------------- public: plans, sign-up, sign-in
  app.get('/api/portal/plans', async () => {
    const settings = await getSettings(db);
    const plans = (await db.query(`SELECT * FROM plans WHERE active AND edition='cloud' ORDER BY base_cents, id`)).rows.map(planView);
    return { plans, trial_days: settings.trial_days, site_url: siteUrl(ctx) };
  });

  app.post('/api/portal/signup', async (req, reply) => {
    const b = z.object({
      email,
      name: z.string().trim().min(2).max(120),
      company: optionalText(160),
      country: country.nullable().optional(),
      phone: optionalText(40),
      accept_terms: z.literal(true, { error: t('You must accept the terms of service') }),
    }).parse(req.body);
    const now = ctx.now();
    await throttle(db, 'signup_ip', req.ip ?? 'unknown', SIGNUPS_PER_IP_HOUR, 3600);
    const created = await db.tx(async (q) => {
      // An existing account gets a sign-in code instead: the answer is the same, so the form does not reveal who has an account.
      if ((await q.query(`SELECT 1 FROM customers WHERE lower(email)=lower($1)`, [b.email])).rows.length) return false;
      const settings = await getSettings(q);
      const plan = (await q.query(`SELECT * FROM plans WHERE active AND edition='cloud' ORDER BY (code='cloud-standard') DESC, base_cents, id LIMIT 1`)).rows[0];
      const trialing = settings.trial_days > 0;
      const c = (await q.query(`INSERT INTO customers (email, name, company, country, phone, status, terms_accepted_at, signup_ip, created_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$7) RETURNING id`,
        [b.email, b.name, b.company ?? null, b.country ?? null, b.phone ?? null, trialing ? 'trialing' : 'active', now, req.ip ?? null])).rows[0];
      if (plan) {
        const end = new Date(now.getTime() + settings.trial_days * 86_400_000);
        await q.query(`INSERT INTO subscriptions (customer_id, plan_id, status, servers_billed, amount_cents, currency, current_period_start, current_period_end, provider, created_at)
          VALUES ($1,$2,$3,0,$4,$5,$6,$7,'manual',$6)`, [c.id, plan.id, trialing ? 'trialing' : 'active', periodAmount(plan, 0), plan.currency, now, end]);
      }
      await addEvent(q, c.id, 'signup', t('Account created from the sign-up form'), { plan: plan?.code ?? null, trial_days: settings.trial_days }, true, now);
      await audit(q, { system: 'portal', ip: req.ip }, 'customer.signup', `customer:${c.id}`, { email: b.email, plan: plan?.code ?? null });
      return true;
    });
    try {
      await requestPortalCode(db, ctx.mailer, cfg.appKey, b.email, req.ip, loginUrl, created);
    } catch (e) {
      // An existing address that just asked for a code: same answer as a new sign-up.
      if (!(e instanceof HttpError && e.status === 429 && !created)) throw e;
    }
    return reply.code(202).send({ ok: true });
  });

  app.post('/api/portal/login/start', async (req, reply) => {
    const b = z.object({ email }).parse(req.body);
    await requestPortalCode(db, ctx.mailer, cfg.appKey, b.email, req.ip, loginUrl);
    return reply.code(204).send();
  });

  app.post('/api/portal/login/verify', async (req, reply) => {
    const b = z.object({ email, code: z.string().max(20) }).parse(req.body);
    const c = await verifyPortalCode(db, cfg.appKey, b.email, b.code, req.ip);
    const me = await openSession(req, reply, c.id);
    await audit(db, { system: 'portal', ip: req.ip }, 'portal.login', `customer:${c.id}`);
    return me;
  });

  // ---------------------------------------------------------------- session and account
  app.get('/api/portal/me', async (req) => meBody(customerId(req), req.portal!.csrf));

  app.post('/api/portal/logout', async (req, reply) => {
    if (req.portalToken) await destroyPortalSession(db, req.portalToken);
    clearPortalCookie(reply, cfg.cookieSecure);
    return reply.code(204).send();
  });

  app.patch('/api/portal/profile', async (req) => {
    const cid = customerId(req);
    const b = z.object({ name: z.string().trim().min(2).max(120).optional(), company: optionalText(160), country: country.nullable().optional(), phone: optionalText(40) }).strict().parse(req.body);
    const sets: string[] = [];
    const vals: unknown[] = [cid];
    for (const [k, v] of Object.entries(b)) { if (v !== undefined) { vals.push(v); sets.push(`${k}=$${vals.length}`); } }
    if (sets.length) {
      await db.query(`UPDATE customers SET ${sets.join(', ')} WHERE id=$1`, vals);
      await audit(db, { system: 'portal', ip: req.ip }, 'portal.profile_update', `customer:${cid}`, { fields: Object.keys(b) });
    }
    return meBody(cid, req.portal!.csrf);
  });

  // ---------------------------------------------------------------- servers (connected installations)
  const panelOut = (p: any) => ({
    id: p.id, label: p.label, url: p.url || null, version: p.version, status: p.status, region: p.region, read_only: p.read_only,
    last_seen_at: p.last_seen_at, created_at: p.created_at, servers_count: Number(p.servers_count ?? 0),
  });
  const PANELS = `SELECT p.*, (SELECT count(*)::int FROM servers s WHERE s.panel_id=p.id AND s.removed_at IS NULL) AS servers_count FROM panels p`;
  const serverOut = (s: any) => { const { customer: _c, ...rest } = serverView(s); return rest; };

  /**
   * The customer's fleet: installations, servers (filters q, status, panel_id; sort), and a summary of the whole fleet.
   * Without filters every active server is returned (at most 1000).
   */
  app.get('/api/portal/servers', async (req) => {
    const cid = customerId(req);
    const f = z.object({
      q: z.string().trim().max(100).optional(),
      status: z.enum(['online', 'offline', 'provisioning', 'error']).optional(),
      panel_id: z.coerce.number().int().positive().optional(),
      sort: z.enum(['name', 'status', 'cpu_pct', 'mem_pct', 'disk_pct', 'sites_count', 'last_seen_at']).default('name'),
      order: z.enum(['asc', 'desc']).default('asc'),
    }).parse(req.query);
    const where = ['s.customer_id=$1', 's.removed_at IS NULL'];
    const vals: unknown[] = [cid];
    if (f.q) { vals.push(`%${f.q}%`); where.push(`(s.name ILIKE $${vals.length} OR COALESCE(s.ip,'') ILIKE $${vals.length})`); }
    if (f.status) { vals.push(f.status); where.push(`s.status=$${vals.length}`); }
    if (f.panel_id) { vals.push(f.panel_id); where.push(`s.panel_id=$${vals.length}`); }
    const order = `s.${f.sort} ${f.order === 'desc' ? 'DESC' : 'ASC'} NULLS LAST, s.id`;
    const [panels, servers, summary] = await Promise.all([
      db.query(`${PANELS} WHERE p.customer_id=$1 ORDER BY p.id`, [cid]),
      db.query(`${SERVER_SQL} WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT 1000`, vals),
      db.query(`SELECT count(*)::int AS total, count(*) FILTER (WHERE status='online')::int AS online, count(*) FILTER (WHERE status='offline')::int AS offline,
          count(*) FILTER (WHERE status='provisioning')::int AS provisioning, count(*) FILTER (WHERE status='error')::int AS error,
          COALESCE(sum(sites_count),0)::int AS sites, count(*) FILTER (WHERE disk_pct >= 90 OR cpu_pct >= 90 OR mem_pct >= 90)::int AS hot
        FROM servers WHERE customer_id=$1 AND removed_at IS NULL`, [cid]),
    ]);
    return { panels: panels.rows.map(panelOut), servers: servers.rows.map(serverOut), summary: summary.rows[0] };
  });

  /** One server of the fleet: identity, installation, last values, 24-hour load history and its share of the bill. */
  app.get('/api/portal/servers/:id', async (req) => {
    const cid = customerId(req);
    const sid = idParam.parse(req.params).id;
    const s = (await db.query(`${SERVER_SQL} WHERE s.id=$1 AND s.customer_id=$2`, [sid, cid])).rows[0];
    if (!s) throw notFound(t('Server'));
    const [panel, samples, rank, sub] = await Promise.all([
      db.query(`${PANELS} WHERE p.id=$1`, [s.panel_id]),
      db.query(`SELECT at, status, cpu_pct, mem_pct, disk_pct FROM server_samples WHERE server_id=$1 AND at > $2::timestamptz - interval '24 hours' ORDER BY at`, [sid, ctx.now()]),
      // Billing order: the oldest active servers use the included places first.
      db.query(`SELECT count(*)::int AS n FROM servers WHERE customer_id=$1 AND removed_at IS NULL AND (created_at < $2 OR (created_at = $2 AND id < $3))`, [cid, s.created_at, s.id]),
      db.query(`SELECT p.included_servers, p.extra_server_cents, p.currency FROM subscriptions su JOIN plans p ON p.id=su.plan_id WHERE su.customer_id=$1 AND su.status <> 'canceled' ORDER BY su.id DESC LIMIT 1`, [cid]),
    ]);
    const plan = sub.rows[0];
    const included = plan ? Number(rank.rows[0].n) < plan.included_servers : null;
    return {
      ...serverOut(s), created_at: s.created_at,
      panel: panel.rows[0] ? panelOut(panel.rows[0]) : null,
      history: samples.rows,
      billing: plan ? { included, monthly_cents: s.removed_at || included ? 0 : plan.extra_server_cents, currency: plan.currency } : null,
    };
  });

  async function ownPanel(cid: number, req: FastifyRequest) {
    const pid = idParam.parse(req.params).id;
    const p = (await db.query(`${PANELS} WHERE p.id=$1 AND p.customer_id=$2`, [pid, cid])).rows[0];
    if (!p) throw notFound(t('Installation'));
    return p;
  }

  async function writable(cid: number) {
    const c = (await db.query(`SELECT status FROM customers WHERE id=$1`, [cid])).rows[0];
    if (c?.status === 'suspended') throw conflict(t('Your account is suspended: settle the open invoices to make changes again'), 'account_suspended');
  }

  app.post('/api/portal/panels', async (req, reply) => {
    const cid = customerId(req);
    const b = z.object({
      label: z.string().trim().min(1).max(80),
      url: z.union([z.literal(''), z.url({ protocol: /^https?$/ }).max(300)]).optional().transform((u) => (u ? u.replace(/\/+$/, '') : '')),
    }).parse(req.body);
    await writable(cid);
    const r = await db.tx(async (q) => {
      const n = Number((await q.query(`SELECT count(*)::int AS n FROM panels WHERE customer_id=$1`, [cid])).rows[0].n);
      if (n >= MAX_PANELS_PER_CUSTOMER) throw conflict(t('Limit of {max} installations reached: contact us to raise it', { max: MAX_PANELS_PER_CUSTOMER }), 'panel_limit');
      const p = (await q.query(`INSERT INTO panels (customer_id, url, label, created_at) VALUES ($1,$2,$3,$4) RETURNING id`, [cid, b.url, b.label, ctx.now()])).rows[0];
      const token = await issuePanelToken(q, p.id);
      await addEvent(q, cid, 'panel.created', t('Installation "{label}" added', { label: b.label }), { panel_id: p.id }, true, ctx.now());
      await audit(q, { system: 'portal', ip: req.ip }, 'portal.panel_create', `panel:${p.id}`, { customer_id: cid, label: b.label });
      return { id: p.id, token };
    });
    const p = (await db.query(`${PANELS} WHERE p.id=$1`, [r.id])).rows[0];
    // The token is shown once: it goes into the installation's configuration.
    return reply.code(201).send({ panel: panelOut(p), token: r.token, install_command: installCommand(ctx, r.token), console_url: cfg.publicUrl });
  });

  app.post('/api/portal/panels/:id/token', async (req) => {
    const cid = customerId(req);
    const p = await ownPanel(cid, req);
    await writable(cid);
    const token = await db.tx(async (q) => {
      const tk = await issuePanelToken(q, p.id);
      await audit(q, { system: 'portal', ip: req.ip }, 'portal.panel_token_rotate', `panel:${p.id}`, { customer_id: cid });
      return tk;
    });
    return { token, install_command: installCommand(ctx, token), console_url: cfg.publicUrl };
  });

  app.delete('/api/portal/panels/:id', async (req, reply) => {
    const cid = customerId(req);
    const p = await ownPanel(cid, req);
    // A connected installation is removed from the panel itself (its servers stop being billed when it stops reporting them).
    if (p.last_seen_at) throw conflict(t('This installation has already connected: uninstall it from the server to remove it'), 'panel_connected');
    await db.tx(async (q) => {
      await q.query(`DELETE FROM panels WHERE id=$1`, [p.id]);
      await audit(q, { system: 'portal', ip: req.ip }, 'portal.panel_delete', `panel:${p.id}`, { customer_id: cid });
    });
    return reply.code(204).send();
  });

  // ---------------------------------------------------------------- invoices and payment
  const invoiceOut = (i: any) => { const { customer: _c, is_demo: _d, ...rest } = invoiceView(i); return { ...rest, pdf_url: `/api/portal/invoices/${i.id}/pdf` }; };

  app.get('/api/portal/invoices', async (req) => {
    const cid = customerId(req);
    return (await db.query(`${INVOICE_SQL} WHERE i.customer_id=$1 AND i.status <> 'draft' ORDER BY i.issued_at DESC NULLS LAST, i.id DESC LIMIT 100`, [cid])).rows.map(invoiceOut);
  });

  async function ownInvoice(cid: number, req: FastifyRequest) {
    const iid = idParam.parse(req.params).id;
    const i = (await db.query(`${INVOICE_SQL} WHERE i.id=$1 AND i.customer_id=$2 AND i.status <> 'draft'`, [iid, cid])).rows[0];
    if (!i) throw notFound(t('Invoice'));
    return i;
  }

  app.get('/api/portal/invoices/:id/pdf', async (req, reply) => {
    const i = await ownInvoice(customerId(req), req);
    const d = i.billing_details ?? {};
    const settings = await getSettings(db);
    const pdf = invoicePdf({
      number: i.number, status: i.status, issued_at: i.issued_at, due_at: i.due_at, paid_at: i.paid_at, currency: i.currency, total_cents: i.total_cents,
      period_start: i.period_start, period_end: i.period_end,
      seller: d.seller ?? settings.company, buyer: d.buyer ?? { name: i.c_name, company: null, email: i.c_email, country: null },
      lines: typeof i.lines === 'string' ? JSON.parse(i.lines) : i.lines,
    });
    return reply.header('content-type', 'application/pdf').header('content-disposition', `inline; filename="facture-${i.number}.pdf"`).header('cache-control', 'private, no-store').send(pdf);
  });

  /** Payment providers the customer may use: enabled in the settings, configured, and accepting the currency. */
  async function usableProviders(currency: string) {
    const settings = await getSettings(db);
    const out: string[] = [];
    for (const name of [...REAL_PROVIDERS, 'fake'] as ProviderName[]) {
      const p = ctx.providers[name];
      if (!p || !p.configured() || !p.currencies.includes(currency)) continue;
      if (name !== 'fake' && !settings.providers[name as (typeof REAL_PROVIDERS)[number]].enabled) continue;
      if (name === 'fake' && !cfg.fakePayments) continue;
      out.push(name);
    }
    return out;
  }

  app.get('/api/portal/invoices/:id/providers', async (req) => {
    const i = await ownInvoice(customerId(req), req);
    return { providers: await usableProviders(i.currency) };
  });

  app.post('/api/portal/invoices/:id/pay', async (req) => {
    const cid = customerId(req);
    const i = await ownInvoice(cid, req);
    const b = z.object({ provider: z.enum([...REAL_PROVIDERS, 'fake']) }).parse(req.body);
    if (i.status !== 'open') throw conflict(t('This invoice is not awaiting payment'), 'invalid_status');
    if (!(await usableProviders(i.currency)).includes(b.provider)) throw unprocessable(t('This payment method is not available'), 'provider_disabled');
    const provider = ctx.providers[b.provider as ProviderName]!;
    const c = (await db.query(`SELECT id, email, name, country, phone FROM customers WHERE id=$1`, [cid])).rows[0];
    const base = cfg.publicUrl;
    try {
      const r = await provider.createCheckout({ invoice: { id: i.id, number: i.number, total_cents: i.total_cents, currency: i.currency }, customer: c,
        successUrl: `${base}/app/factures?paid=${encodeURIComponent(i.number)}`, cancelUrl: `${base}/app/factures`, notifyUrl: `${base}/api/webhooks/${b.provider}` });
      await audit(db, { system: 'portal', ip: req.ip }, 'portal.invoice_checkout', `invoice:${i.id}`, { provider: b.provider, provider_ref: r.provider_ref });
      return { url: r.url, provider: b.provider };
    } catch (e) {
      if (e instanceof ProviderError) throw new HttpError(422, e.message, 'provider_error');
      throw e;
    }
  });
}
