import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../context.js';
import { APP_VERSION, SCHEMA_VERSION } from '../db/index.js';
import { audit, ROLES } from '../lib/audit.js';
import { conflict, notFound, unprocessable } from '../lib/http.js';
import { listQuery, page, Where } from '../lib/list.js';
import { REAL_PROVIDERS } from '../providers/types.js';
import { OFFLINE_AFTER_MINUTES } from '../services/alerts.js';
import { templates } from '../services/mail.js';
import { getSettings, mergeSettings, saveSettings, settingsSchema } from '../services/settings.js';
import { id, PERM, staff } from './guard.js';

const DAY = 86_400_000;
const dateQ = z.iso.datetime({ offset: true }).or(z.iso.date()).optional();

export function registerAdmin(app: FastifyInstance, ctx: Ctx) {
  const { db } = ctx;

  app.get('/api/health', async () => {
    let ok = true;
    try { await db.query('SELECT 1'); } catch { ok = false; }
    return { ok, version: APP_VERSION, db: ok, schema: SCHEMA_VERSION };
  });

  // ---------------------------------------------------------------- dashboard (computed in SQL)
  app.get('/api/dashboard', async (req) => {
    staff(req);
    const now = ctx.now();
    const settings = await getSettings(db);
    const cur = settings.default_currency;
    const cutoff = new Date(now.getTime() - OFFLINE_AFTER_MINUTES * 60_000);
    const [mrr, customers, servers, signups, revenue, churn, failed, alerts] = await Promise.all([
      db.query(`SELECT s.currency, COALESCE(sum(CASE WHEN p.interval='year' THEN round(s.amount_cents/12.0) ELSE s.amount_cents END),0)::float8 AS cents
        FROM subscriptions s JOIN plans p ON p.id=s.plan_id JOIN customers c ON c.id=s.customer_id
        WHERE s.status IN ('active','past_due') AND c.status <> 'closed' GROUP BY s.currency ORDER BY s.currency`),
      db.query(`SELECT count(*) FILTER (WHERE status <> 'closed')::int AS total, count(*) FILTER (WHERE status='active')::int AS active,
        count(*) FILTER (WHERE status='trialing')::int AS trialing, count(*) FILTER (WHERE status='past_due')::int AS past_due,
        count(*) FILTER (WHERE status='suspended')::int AS suspended, count(*) FILTER (WHERE status='closed')::int AS closed FROM customers`),
      db.query(`SELECT count(*)::int AS total,
        count(*) FILTER (WHERE status='online' AND last_seen_at >= $1)::int AS online,
        count(*) FILTER (WHERE status IN ('offline','error') OR (status='online' AND (last_seen_at IS NULL OR last_seen_at < $1)))::int AS offline
        FROM servers WHERE removed_at IS NULL`, [cutoff]),
      db.query(`SELECT to_char(d, 'YYYY-MM-DD') AS date, (SELECT count(*)::int FROM customers c WHERE (c.created_at AT TIME ZONE 'UTC')::date = d::date) AS count
        FROM generate_series((($1::timestamptz AT TIME ZONE 'UTC')::date - 29)::timestamp, ($1::timestamptz AT TIME ZONE 'UTC')::date::timestamp, interval '1 day') d ORDER BY d`, [now]),
      db.query(`SELECT to_char(d, 'YYYY-MM-DD') AS date, cur.currency, (SELECT COALESCE(sum(p.amount_cents - p.refunded_cents),0)::float8 FROM payments p
          WHERE p.status IN ('succeeded','refunded') AND p.currency=cur.currency AND (p.created_at AT TIME ZONE 'UTC')::date = d::date) AS cents
        FROM generate_series((($1::timestamptz AT TIME ZONE 'UTC')::date - 29)::timestamp, ($1::timestamptz AT TIME ZONE 'UTC')::date::timestamp, interval '1 day') d
        CROSS JOIN (SELECT DISTINCT currency FROM payments WHERE created_at >= $1::timestamptz - interval '30 days' UNION SELECT $2::text) cur
        ORDER BY d, cur.currency`, [now, cur]),
      db.query(`SELECT count(*) FILTER (WHERE status='canceled' AND canceled_at >= $1 AND canceled_at <= $2)::int AS canceled,
        count(*) FILTER (WHERE status IN ('active','past_due'))::int AS active FROM subscriptions`, [new Date(now.getTime() - 30 * DAY), now]),
      db.query(`SELECT count(*)::int AS n FROM payments WHERE status='failed' AND created_at >= $1`, [new Date(now.getTime() - 7 * DAY)]),
      db.query(`SELECT count(*)::int AS n FROM alerts WHERE resolved_at IS NULL`),
    ]);
    const byCur = mrr.rows.map((r) => ({ currency: r.currency, cents: Number(r.cents) }));
    const c = churn.rows[0];
    const base = c.active + c.canceled;
    return {
      mrr_cents: byCur.find((r) => r.currency === cur)?.cents ?? 0, currency: cur, mrr: byCur,
      customers: customers.rows[0], servers: servers.rows[0],
      signups_30d: signups.rows.map((r) => ({ date: r.date, count: Number(r.count) })),
      revenue_30d: revenue.rows.map((r) => ({ date: r.date, currency: r.currency, cents: Number(r.cents) })),
      churn_rate_30d: base ? Math.round((c.canceled / base) * 10_000) / 10_000 : 0,
      failed_payments_7d: failed.rows[0].n, open_alerts: alerts.rows[0].n,
    };
  });

  // ---------------------------------------------------------------- staff (owner only)
  const staffView = (s: any) => ({ id: s.id, email: s.email, name: s.name, role: s.role, disabled: s.disabled, last_login_at: s.last_login_at, invited: !s.last_login_at, created_at: s.created_at,
    mfa: { totp: s.totp_confirmed, passkeys: Number(s.passkeys ?? 0) } });
  const STAFF_SQL = `SELECT st.*, (SELECT count(*)::int FROM passkeys p WHERE p.staff_id=st.id) AS passkeys FROM staff st`;
  const owners = async () => Number((await db.query(`SELECT count(*)::int AS n FROM staff WHERE role='owner' AND NOT disabled`)).rows[0].n);

  app.get('/api/staff', async (req) => {
    staff(req, PERM.staff);
    return (await db.query(`${STAFF_SQL} ORDER BY st.id`)).rows.map(staffView);
  });

  app.post('/api/staff', async (req, reply) => {
    const a = staff(req, PERM.staff);
    const b = z.object({ email: z.string().trim().toLowerCase().email().max(254), name: z.string().trim().min(1).max(100), role: z.enum(ROLES as [string, ...string[]]) }).parse(req.body);
    if ((await db.query(`SELECT 1 FROM staff WHERE lower(email)=$1`, [b.email])).rows.length) throw conflict('Un membre de l\'équipe a déjà cette adresse');
    const s = await db.tx(async (q) => {
      const r = (await q.query(`INSERT INTO staff (email, name, role, invited_by) VALUES ($1,$2,$3,$4) RETURNING *`, [b.email, b.name, b.role, a.id])).rows[0];
      await audit(q, a, 'staff.invite', `staff:${r.id}`, { email: b.email, role: b.role });
      return r;
    });
    await ctx.mailer.send({ to: b.email, ...templates.invite(b.name, ctx.cfg.publicUrl, a.name) });
    return reply.code(201).send(staffView({ ...s, passkeys: 0 }));
  });

  app.patch('/api/staff/:id', async (req) => {
    const a = staff(req, PERM.staff);
    const sid = id(req);
    const b = z.object({ name: z.string().trim().min(1).max(100).optional(), role: z.enum(ROLES as [string, ...string[]]).optional(), disabled: z.boolean().optional() }).strict().parse(req.body);
    const s = (await db.query(`SELECT * FROM staff WHERE id=$1`, [sid])).rows[0];
    if (!s) throw notFound('Membre de l\'équipe');
    if (sid === a.id && (b.role !== undefined && b.role !== s.role || b.disabled)) throw unprocessable('Vous ne pouvez pas changer votre propre rôle ni désactiver votre compte', 'self_change');
    const losesOwner = s.role === 'owner' && !s.disabled && ((b.role && b.role !== 'owner') || b.disabled);
    if (losesOwner && (await owners()) <= 1) throw unprocessable('Il doit rester au moins un propriétaire actif', 'last_owner');
    await db.tx(async (q) => {
      await q.query(`UPDATE staff SET name=COALESCE($2,name), role=COALESCE($3,role), disabled=COALESCE($4,disabled) WHERE id=$1`, [sid, b.name ?? null, b.role ?? null, b.disabled ?? null]);
      // A change of rights ends the member's sessions.
      if ((b.role && b.role !== s.role) || b.disabled) await q.query(`DELETE FROM staff_sessions WHERE staff_id=$1`, [sid]);
      await audit(q, a, 'staff.update', `staff:${sid}`, b);
    });
    return staffView((await db.query(`${STAFF_SQL} WHERE st.id=$1`, [sid])).rows[0]);
  });

  app.delete('/api/staff/:id', async (req, reply) => {
    const a = staff(req, PERM.staff);
    const sid = id(req);
    if (sid === a.id) throw unprocessable('Vous ne pouvez pas supprimer votre propre compte', 'self_change');
    const s = (await db.query(`SELECT * FROM staff WHERE id=$1`, [sid])).rows[0];
    if (!s) throw notFound('Membre de l\'équipe');
    if (s.role === 'owner' && !s.disabled && (await owners()) <= 1) throw unprocessable('Il doit rester au moins un propriétaire actif', 'last_owner');
    await db.tx(async (q) => {
      await q.query(`DELETE FROM staff WHERE id=$1`, [sid]);
      await audit(q, a, 'staff.delete', `staff:${sid}`, { email: s.email });
    });
    return reply.code(204).send();
  });

  // ---------------------------------------------------------------- audit log
  app.get('/api/audit', async (req) => {
    staff(req, PERM.audit);
    const q = listQuery.extend({ actor: z.string().max(254).optional(), action: z.string().max(80).optional(), target: z.string().max(80).optional(), from: dateQ, to: dateQ, per_page: z.coerce.number().int().min(1).max(200).default(50) }).parse(req.query);
    const w = new Where();
    if (q.actor) /^\d+$/.test(q.actor) ? w.add(`actor_id = ?`, Number(q.actor)) : w.add(`actor ILIKE ?`, `%${q.actor}%`);
    // "customer." matches every customer action; an exact name matches itself.
    if (q.action) q.action.endsWith('.') ? w.add(`action LIKE ?`, `${q.action}%`) : w.add(`action = ?`, q.action);
    if (q.target) w.add(`target = ?`, q.target);
    if (q.from) w.add(`at >= ?`, q.from);
    if (q.to) w.add(`at <= ?`, q.to);
    if (q.q) w.add(`(action ILIKE ? OR actor ILIKE ? OR COALESCE(target,'') ILIKE ?)`, `%${q.q}%`, `%${q.q}%`, `%${q.q}%`);
    const total = Number((await db.query(`SELECT count(*)::int AS n FROM audit_log ${w.sql}`, w.params)).rows[0].n);
    w.params.push(q.per_page, (q.page - 1) * q.per_page);
    const rows = (await db.query(`SELECT id, at, actor_id, actor, action, target, ip, details FROM audit_log ${w.sql} ORDER BY at ${q.order === 'asc' ? 'ASC' : 'DESC'}, id ${q.order === 'asc' ? 'ASC' : 'DESC'} LIMIT $${w.params.length - 1} OFFSET $${w.params.length}`, w.params)).rows;
    return page(rows.map((r) => ({ ...r, id: Number(r.id) })), total, q);
  });

  // ---------------------------------------------------------------- settings
  const settingsOut = async () => {
    const s = await getSettings(db);
    // Provider secrets live in environment variables only; the API says whether they are set, never their value.
    const providers = Object.fromEntries(REAL_PROVIDERS.map((p) => [p, { enabled: s.providers[p].enabled, configured: !!ctx.providers[p]?.configured() }]));
    return { ...s, providers };
  };

  app.get('/api/settings', async (req) => {
    staff(req, PERM.settingsRead);
    return settingsOut();
  });

  app.put('/api/settings', async (req) => {
    const a = staff(req, PERM.settingsWrite);
    const body = z.record(z.string(), z.unknown()).parse(req.body);
    // Clients may send back the "configured" flags they received: they are ignored.
    if (body.providers && typeof body.providers === 'object') {
      for (const v of Object.values(body.providers as Record<string, any>)) if (v && typeof v === 'object') delete v.configured;
    }
    const current = await getSettings(db);
    const next = settingsSchema.parse(mergeSettings(current, body));
    for (const p of REAL_PROVIDERS) {
      if (next.providers[p].enabled && !current.providers[p].enabled && !ctx.providers[p]?.configured()) {
        throw unprocessable(`Impossible d'activer ${p} : ses variables d'environnement ne sont pas définies sur le serveur`, 'provider_not_configured');
      }
    }
    await db.tx(async (q) => {
      await saveSettings(q, next);
      await audit(q, a, 'settings.update', 'settings', { keys: Object.keys(body) });
    });
    return settingsOut();
  });

  // ---------------------------------------------------------------- alerts
  app.get('/api/alerts', async (req) => {
    staff(req);
    const q = z.object({ status: z.enum(['open', 'resolved', 'all']).default('all'), kind: z.string().max(40).optional() }).parse(req.query);
    const w = new Where();
    if (q.status === 'open') w.add(`resolved_at IS NULL`);
    if (q.status === 'resolved') w.add(`resolved_at IS NOT NULL`);
    if (q.kind) w.add(`kind = ?`, q.kind);
    return (await db.query(`SELECT id, level, kind, message, target, created_at, resolved_at FROM alerts ${w.sql} ORDER BY (resolved_at IS NULL) DESC, created_at DESC, id DESC LIMIT 500`, w.params)).rows;
  });

  app.post('/api/alerts/:id/resolve', async (req) => {
    const a = staff(req, PERM.alerts);
    const aid = id(req);
    const al = (await db.query(`SELECT * FROM alerts WHERE id=$1`, [aid])).rows[0];
    if (!al) throw notFound('Alerte');
    if (al.resolved_at) throw conflict('Alerte déjà résolue', 'already_resolved');
    const r = await db.tx(async (q) => {
      const row = (await q.query(`UPDATE alerts SET resolved_at=$2, resolved_by=$3 WHERE id=$1 RETURNING id, level, kind, message, target, created_at, resolved_at`, [aid, ctx.now(), a.id])).rows[0];
      await audit(q, a, 'alert.resolve', `alert:${aid}`, { kind: al.kind, target: al.target });
      return row;
    });
    return r;
  });

}
