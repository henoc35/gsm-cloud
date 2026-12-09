import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../context.js';
import { audit } from '../lib/audit.js';
import { conflict, notFound } from '../lib/http.js';
import { limitOffset, listQuery, orderBy, page, Where } from '../lib/list.js';
import { issuePanelToken, queueCommand } from '../services/panels.js';
import { id, PERM, staff } from './guard.js';
import { count, PANEL_SQL, panelView, SERVER_SQL, serverView } from './views.js';
import { t } from '../lib/i18n.js';

const version = z.string().trim().regex(/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/, t('Version expected in the 1.2.3 format'));

/** Servers and panels of the customers, as reported by the panels' heartbeats. */
export function registerInfra(app: FastifyInstance, ctx: Ctx) {
  const { db } = ctx;

  app.get('/api/servers', async (req) => {
    staff(req);
    const q = listQuery.extend({
      customer_id: z.coerce.number().int().positive().optional(), panel_id: z.coerce.number().int().positive().optional(),
      region: z.string().max(40).optional(), include_removed: z.enum(['0', '1']).default('0'),
    }).parse(req.query);
    const w = new Where();
    if (q.include_removed === '0') w.add(`s.removed_at IS NULL`);
    if (q.q) w.add(`(s.name ILIKE ? OR COALESCE(s.ip,'') ILIKE ? OR c.email ILIKE ?)`, `%${q.q}%`, `%${q.q}%`, `%${q.q}%`);
    if (q.status) w.add(`s.status = ?`, q.status);
    if (q.customer_id) w.add(`s.customer_id = ?`, q.customer_id);
    if (q.panel_id) w.add(`s.panel_id = ?`, q.panel_id);
    if (q.region) w.add(`s.region = ?`, q.region);
    const base = `${SERVER_SQL} ${w.sql}`;
    const total = await count(db, base, w.params);
    const order = orderBy(q, { name: 's.name', last_seen_at: 's.last_seen_at', cpu_pct: 's.cpu_pct', mem_pct: 's.mem_pct', disk_pct: 's.disk_pct', sites_count: 's.sites_count', status: 's.status', created_at: 's.created_at' }, 'created_at').replace(', id DESC', ', s.id DESC');
    return page((await db.query(`${base} ${order} ${limitOffset(q, w)}`, w.params)).rows.map(serverView), total, q);
  });

  app.get('/api/servers/:id', async (req) => {
    staff(req);
    const s = (await db.query(`${SERVER_SQL} WHERE s.id=$1`, [id(req)])).rows[0];
    if (!s) throw notFound(t('Server'));
    return serverView(s);
  });

  app.get('/api/panels', async (req) => {
    staff(req);
    const q = listQuery.extend({ customer_id: z.coerce.number().int().positive().optional(), region: z.string().max(40).optional(), version: z.string().max(40).optional() }).parse(req.query);
    const w = new Where();
    if (q.q) w.add(`(p.url ILIKE ? OR c.email ILIKE ? OR c.name ILIKE ?)`, `%${q.q}%`, `%${q.q}%`, `%${q.q}%`);
    if (q.status) w.add(`p.status = ?`, q.status);
    if (q.customer_id) w.add(`p.customer_id = ?`, q.customer_id);
    if (q.region) w.add(`p.region = ?`, q.region);
    if (q.version) w.add(`p.version = ?`, q.version);
    const base = `${PANEL_SQL} ${w.sql}`;
    const total = await count(db, base, w.params);
    const order = orderBy(q, { created_at: 'p.created_at', last_seen_at: 'p.last_seen_at', version: 'p.version', status: 'p.status' }, 'created_at').replace(', id DESC', ', p.id DESC');
    return page((await db.query(`${base} ${order} ${limitOffset(q, w)}`, w.params)).rows.map(panelView), total, q);
  });

  async function getPanel(pid: number) {
    const p = (await db.query(`${PANEL_SQL} WHERE p.id=$1`, [pid])).rows[0];
    if (!p) throw notFound(t('Panel'));
    return p;
  }

  app.get('/api/panels/:id', async (req) => {
    staff(req);
    const pid = id(req);
    const p = await getPanel(pid);
    const [servers, commands] = await Promise.all([
      db.query(`${SERVER_SQL} WHERE s.panel_id=$1 AND s.removed_at IS NULL ORDER BY s.id`, [pid]),
      db.query(`SELECT id, kind, payload, created_at, delivered_at FROM panel_commands WHERE panel_id=$1 ORDER BY id DESC LIMIT 20`, [pid]),
    ]);
    return { ...panelView(p), servers: servers.rows.map(serverView), commands: commands.rows };
  });

  app.post('/api/panels', async (req, reply) => {
    const a = staff(req, PERM.panels);
    const b = z.object({
      customer_id: z.number().int().positive(),
      url: z.url({ protocol: /^https?$/ }).max(300).transform((u) => u.replace(/\/+$/, '')),
      region: z.string().trim().max(40).nullable().optional(),
    }).parse(req.body);
    if (!(await db.query(`SELECT 1 FROM customers WHERE id=$1`, [b.customer_id])).rows.length) throw notFound(t('Customer'));
    const r = await db.tx(async (q) => {
      const p = (await q.query(`INSERT INTO panels (customer_id, url, region, created_at) VALUES ($1,$2,$3,$4) RETURNING id`, [b.customer_id, b.url, b.region ?? null, ctx.now()])).rows[0];
      const token = await issuePanelToken(q, p.id);
      await audit(q, a, 'panel.create', `panel:${p.id}`, { customer_id: b.customer_id, url: b.url });
      return { id: p.id, token };
    });
    // The token is shown once: it goes into the panel's configuration (CONSOLE_INGEST_TOKEN).
    return reply.code(201).send({ panel: panelView(await getPanel(r.id)), token: r.token });
  });

  app.post('/api/panels/:id/token', async (req) => {
    const a = staff(req, PERM.panels);
    const pid = id(req);
    await getPanel(pid);
    const token = await db.tx(async (q) => {
      const t = await issuePanelToken(q, pid);
      await audit(q, a, 'panel.token_rotate', `panel:${pid}`);
      return t;
    });
    return { token };
  });

  app.post('/api/panels/:id/upgrade', async (req) => {
    const a = staff(req, PERM.panels);
    const pid = id(req);
    const b = z.object({ version }).parse(req.body);
    const p = await getPanel(pid);
    if (p.version === b.version) throw conflict(t('The panel is already on this version'), 'same_version');
    if (p.status === 'upgrading') throw conflict(t('An update is already running'), 'upgrade_running');
    await db.tx(async (q) => {
      await q.query(`UPDATE panels SET target_version=$2, status='upgrading' WHERE id=$1`, [pid, b.version]);
      // Staged: the panel upgrades itself first, then its agents one by one.
      await queueCommand(q, pid, 'upgrade', { version: b.version, stages: ['panel', 'agents'] });
      await audit(q, a, 'panel.upgrade', `panel:${pid}`, { from: p.version, to: b.version });
    });
    return panelView(await getPanel(pid));
  });

  app.post('/api/panels/:id/restart', async (req) => {
    const a = staff(req, PERM.panels);
    const pid = id(req);
    const p = await getPanel(pid);
    if (p.status === 'upgrading') throw conflict(t('Update running: wait for it to finish'), 'upgrade_running');
    await db.tx(async (q) => {
      await q.query(`UPDATE panels SET status='restarting' WHERE id=$1`, [pid]);
      await queueCommand(q, pid, 'restart', {});
      await audit(q, a, 'panel.restart', `panel:${pid}`);
    });
    return panelView(await getPanel(pid));
  });
}
