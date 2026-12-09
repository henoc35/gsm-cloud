import type { Queryable } from '../db/index.js';
import { t } from '../lib/i18n.js';

export const OFFLINE_AFTER_MINUTES = 10;
export const LICENCE_WARN_DAYS = 30;

/** Opens an alert unless one is already open for the same kind and target. */
export async function openAlert(q: Queryable, kind: string, target: string, level: 'info' | 'warning' | 'critical', message: string, now: Date) {
  await q.query(`INSERT INTO alerts (level, kind, message, target, created_at) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (kind, target) WHERE resolved_at IS NULL DO NOTHING`,
    [level, kind, message, target, now]);
}

export async function resolveAlerts(q: Queryable, kind: string, target: string, now: Date) {
  await q.query(`UPDATE alerts SET resolved_at=$3 WHERE kind=$1 AND target=$2 AND resolved_at IS NULL`, [kind, target, now]);
}

const fmtDate = (d: Date) => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** Offline servers and panels, licence expiry. Runs every few minutes. */
export async function runAlerts(q: Queryable, now: Date) {
  const cutoff = new Date(now.getTime() - OFFLINE_AFTER_MINUTES * 60_000);
  await q.query(`UPDATE servers SET status='offline' WHERE removed_at IS NULL AND status='online' AND last_seen_at < $1`, [cutoff]);
  const offline = (await q.query(
    `SELECT s.id, s.name, c.email FROM servers s JOIN customers c ON c.id=s.customer_id
      WHERE s.removed_at IS NULL AND s.status='offline' AND (s.last_seen_at IS NULL OR s.last_seen_at < $1) AND c.status <> 'closed'`, [cutoff])).rows;
  for (const s of offline) await openAlert(q, 'server_offline', `server:${s.id}`, 'warning', t('Server "{name}" ({email}) offline for more than {OFFLINE_AFTER_MINUTES} minutes', { name: s.name, email: s.email, OFFLINE_AFTER_MINUTES }), now);
  await q.query(`UPDATE panels SET status='offline' WHERE status IN ('running','upgrading','restarting') AND last_seen_at < $1`, [cutoff]);

  await q.query(`UPDATE licences SET status='expired' WHERE status='active' AND expires_at <= $1`, [now]);
  const soon = new Date(now.getTime() + LICENCE_WARN_DAYS * 86_400_000);
  for (const l of (await q.query(`SELECT id, licence_id, licensee, expires_at FROM licences WHERE status='active' AND expires_at <= $1`, [soon])).rows) {
    await openAlert(q, 'licence_expiry', `licence:${l.id}`, 'warning', t('Licence {licence_id} ({licensee}) expires on {value}', { licence_id: l.licence_id, licensee: l.licensee, value: fmtDate(l.expires_at) }), now);
  }
  for (const l of (await q.query(`SELECT id, licence_id, licensee FROM licences WHERE status='expired'`)).rows) {
    await openAlert(q, 'licence_expiry', `licence:${l.id}`, 'critical', t('Licence {licence_id} ({licensee}) has expired', { licence_id: l.licence_id, licensee: l.licensee }), now);
  }
  for (const l of (await q.query(`SELECT id, licence_id, licensee, max_servers, servers_reported FROM licences WHERE status='active' AND servers_reported > max_servers`)).rows) {
    await openAlert(q, 'licence_overuse', `licence:${l.id}`, 'warning', t('Licence {licence_id} ({licensee}) covers {max_servers} server(s); {servers_reported} are in use', { licence_id: l.licence_id, licensee: l.licensee, max_servers: l.max_servers, servers_reported: l.servers_reported }), now);
  }
  // Back under the limit: the overuse alert closes by itself.
  await q.query(`UPDATE alerts a SET resolved_at=$1 FROM licences l WHERE a.kind='licence_overuse' AND a.resolved_at IS NULL AND a.target='licence:' || l.id AND (l.servers_reported IS NULL OR l.servers_reported <= l.max_servers OR l.status <> 'active')`, [now]);
}
