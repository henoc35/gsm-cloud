import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../context.js';
import { audit } from '../lib/audit.js';
import { sha256 } from '../lib/crypto.js';
import { HttpError } from '../lib/http.js';
import { resolveAlerts } from '../services/alerts.js';
import { addEvent } from '../services/customers.js';
import { redeemLink } from '../services/impersonation.js';
import { panelFromToken } from '../services/panels.js';
import { t } from '../lib/i18n.js';

const pct = z.number().min(0).max(100).nullable().optional();
const heartbeat = z.object({
  panel_version: z.string().trim().max(40),
  // Public address of the panel, sent by installations connected from the customer portal.
  panel_url: z.url({ protocol: /^https?$/ }).max(300).optional(),
  status: z.enum(['running', 'error']).default('running'),
  customer: z.object({ last_login_at: z.iso.datetime({ offset: true }).nullable().optional(), mfa_enabled: z.boolean().optional() }).optional(),
  licence: z.object({ id: z.string().max(80), servers_used: z.number().int().min(0).max(100_000) }).optional(),
  servers: z.array(z.object({
    id: z.union([z.string().max(80), z.number().int()]).transform(String),
    name: z.string().trim().min(1).max(120),
    ip: z.string().max(64).nullable().optional(),
    region: z.string().max(40).nullable().optional(),
    status: z.enum(['online', 'offline', 'provisioning', 'error']),
    agent_version: z.string().max(40).nullable().optional(),
    sites_count: z.number().int().min(0).max(100_000).default(0),
    cpu_pct: pct, mem_pct: pct, disk_pct: pct,
  })).max(1000),
});

/**
 * Endpoints called by the customers' panels, authenticated with the panel's own token
 * (Authorization: Bearer gsmp_<id>_<secret>). No session, no CSRF.
 */
export function registerIngest(app: FastifyInstance, ctx: Ctx) {
  const { db } = ctx;
  // Verified tokens are remembered for 5 minutes so that every heartbeat does not pay an argon2 verification.
  const cache = new Map<string, { panelId: number; tokenHash: string; until: number }>();

  async function panelOf(req: FastifyRequest) {
    const auth = String(req.headers.authorization ?? '');
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    const key = sha256(token);
    const hitc = cache.get(key);
    if (hitc && hitc.until > Date.now()) {
      const p = (await db.query(`SELECT * FROM panels WHERE id=$1`, [hitc.panelId])).rows[0];
      // A rotated token changes token_hash: the cached entry no longer matches.
      if (p?.token_hash && p.token_hash === hitc.tokenHash) return p;
    }
    const panel = await panelFromToken(db, token);
    if (!panel) throw new HttpError(401, t('Invalid panel token'), 'invalid_panel_token');
    if (cache.size > 5000) cache.clear();
    cache.set(key, { panelId: panel.id, tokenHash: panel.token_hash, until: Date.now() + 300_000 });
    return panel;
  }

  app.post('/api/ingest/heartbeat', async (req) => {
    const panel = await panelOf(req);
    const b = heartbeat.parse(req.body);
    const now = ctx.now();
    return db.tx(async (q) => {
      const status = panel.status === 'upgrading' && panel.target_version && b.panel_version !== panel.target_version ? 'upgrading' : b.status;
      await q.query(`UPDATE panels SET version=$2, status=$3, last_seen_at=$4, target_version=CASE WHEN $2=target_version THEN NULL ELSE target_version END,
          url=COALESCE($5, url) WHERE id=$1`, [panel.id, b.panel_version, status, now, b.panel_url?.replace(/\/+$/, '') ?? null]);
      const seen: string[] = [];
      for (const s of b.servers) {
        seen.push(s.id);
        const r = (await q.query(
          `INSERT INTO servers (customer_id, panel_id, external_id, name, ip, region, status, agent_version, panel_version, sites_count, cpu_pct, mem_pct, disk_pct, last_seen_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
           ON CONFLICT (panel_id, external_id) DO UPDATE SET name=EXCLUDED.name, ip=EXCLUDED.ip, region=EXCLUDED.region, status=EXCLUDED.status,
             agent_version=EXCLUDED.agent_version, panel_version=EXCLUDED.panel_version, sites_count=EXCLUDED.sites_count, cpu_pct=EXCLUDED.cpu_pct,
             mem_pct=EXCLUDED.mem_pct, disk_pct=EXCLUDED.disk_pct, removed_at=NULL,
             last_seen_at=CASE WHEN EXCLUDED.status='online' THEN EXCLUDED.last_seen_at ELSE servers.last_seen_at END
           RETURNING id`,
          [panel.customer_id, panel.id, s.id, s.name, s.ip ?? null, s.region ?? panel.region, s.status, s.agent_version ?? null, b.panel_version, s.sites_count,
            s.cpu_pct ?? null, s.mem_pct ?? null, s.disk_pct ?? null, s.status === 'online' ? now : null])).rows[0];
        if (s.status === 'online') await resolveAlerts(q, 'server_offline', `server:${r.id}`, now);
        // Load history for the customer's fleet view: at most one sample per server every 5 minutes.
        await q.query(`INSERT INTO server_samples (server_id, at, status, cpu_pct, mem_pct, disk_pct)
          SELECT $1,$2,$3,$4,$5,$6 WHERE NOT EXISTS (SELECT 1 FROM server_samples WHERE server_id=$1 AND at > $2::timestamptz - interval '5 minutes')
          ON CONFLICT DO NOTHING`, [r.id, now, s.status, s.cpu_pct ?? null, s.mem_pct ?? null, s.disk_pct ?? null]);
      }
      // Servers the panel no longer reports were removed: no longer billed.
      await q.query(`UPDATE servers SET removed_at=$3 WHERE panel_id=$1 AND removed_at IS NULL AND NOT (external_id = ANY($2::text[]))`, [panel.id, seen, now]);
      if (b.customer) {
        await q.query(`UPDATE customers SET last_login_at=COALESCE($2, last_login_at), mfa_enabled=COALESCE($3, mfa_enabled) WHERE id=$1`,
          [panel.customer_id, b.customer.last_login_at ?? null, b.customer.mfa_enabled ?? null]);
      }
      if (b.licence) await q.query(`UPDATE licences SET servers_reported=$3 WHERE licence_id=$1 AND (customer_id=$2 OR customer_id IS NULL)`, [b.licence.id, panel.customer_id, b.licence.servers_used]);
      const commands = (await q.query(`UPDATE panel_commands SET delivered_at=$2 WHERE panel_id=$1 AND delivered_at IS NULL RETURNING id, kind, payload, created_at`, [panel.id, now])).rows
        .sort((x, y) => x.id - y.id);
      const fresh = (await q.query(`SELECT read_only FROM panels WHERE id=$1`, [panel.id])).rows[0];
      return { read_only: fresh.read_only, commands, server_time: now.toISOString() };
    });
  });

  app.post('/api/ingest/impersonation/redeem', async (req) => {
    const panel = await panelOf(req);
    const b = z.object({ token: z.string().min(10).max(2000) }).parse(req.body);
    const now = ctx.now();
    return db.tx(async (q) => {
      const r = await redeemLink(q, ctx.cfg.appKey, b.token, panel.id, req.ip, now);
      await addEvent(q, r.customer_id, 'impersonation.used', t('Session opened by {name} (Navirack Cloud team)', { name: r.staff.name }), { reason: r.reason }, true, now);
      await audit(q, { system: `panel:${panel.id}`, ip: req.ip }, 'customer.impersonation_redeemed', `customer:${r.customer_id}`, { staff_id: r.staff_id });
      return { customer_id: r.customer_id, customer_email: r.customer_email, staff: r.staff, reason: r.reason, read_only: !!panel.read_only };
    });
  });
}
