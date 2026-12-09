/**
 * One-time impersonation links (60 s). The link carries
 *   token = base64url(JSON payload) "." base64url(HMAC-SHA256(key, "gsmc-impersonate-1." + payload))
 * with key derived from APP_KEY. The customer's panel never needs the key: it redeems the token through
 * POST /api/ingest/impersonation/redeem (authenticated with its own panel token), which checks the MAC, the
 * expiry, the panel and consumes the token atomically: a link works once.
 */
import { createHmac } from 'node:crypto';
import type { Queryable } from '../db/index.js';
import { randomToken, safeEqual, sha256 } from '../lib/crypto.js';
import { HttpError } from '../lib/http.js';
import { t } from '../lib/i18n.js';

export const IMPERSONATION_TTL_SECONDS = 60;
const PREFIX = 'gsmc-impersonate-1.';

const keyOf = (appKey: Buffer) => createHmac('sha256', appKey).update('impersonation-links').digest();
const mac = (appKey: Buffer, payload: string) => createHmac('sha256', keyOf(appKey)).update(PREFIX + payload).digest('base64url');

export async function issueLink(q: Queryable, appKey: Buffer, p: { customerId: number; panel: { id: number; url: string }; staff: { id: number; name: string; email: string }; reason: string; now: Date }) {
  const jti = randomToken(18);
  const exp = new Date(p.now.getTime() + IMPERSONATION_TTL_SECONDS * 1000);
  const payload = Buffer.from(JSON.stringify({ v: 1, jti, customer_id: p.customerId, panel_id: p.panel.id, staff: { name: p.staff.name, email: p.staff.email }, exp: Math.floor(exp.getTime() / 1000) })).toString('base64url');
  const token = `${payload}.${mac(appKey, payload)}`;
  await q.query(`INSERT INTO impersonation_tokens (jti_hash, customer_id, panel_id, staff_id, reason, expires_at, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [sha256(jti), p.customerId, p.panel.id, p.staff.id, p.reason, exp, p.now]);
  const url = `${p.panel.url.replace(/\/+$/, '')}/console-sso?token=${encodeURIComponent(token)}`;
  return { url, expires_at: exp.toISOString() };
}

/** Consumes a link for the panel that presents it. Throws 401/409 when invalid, expired, already used or for another panel. */
export async function redeemLink(q: Queryable, appKey: Buffer, token: string, panelId: number, ip: string | null, now: Date) {
  const [payload, sig] = token.split('.');
  if (!payload || !sig || !safeEqual(sig, mac(appKey, payload))) throw new HttpError(401, t('Invalid sign-in link'), 'invalid_link');
  let p: any;
  try { p = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); } catch { throw new HttpError(401, t('Invalid sign-in link'), 'invalid_link'); }
  if (p.panel_id !== panelId) throw new HttpError(401, t('Sign-in link meant for another panel'), 'invalid_link');
  const row = (await q.query(`UPDATE impersonation_tokens SET used_at=$3, used_ip=$4 WHERE jti_hash=$1 AND panel_id=$2 AND used_at IS NULL AND expires_at > $3 RETURNING *`,
    [sha256(String(p.jti)), panelId, now, ip])).rows[0];
  if (!row) {
    const known = (await q.query(`SELECT used_at FROM impersonation_tokens WHERE jti_hash=$1`, [sha256(String(p.jti))])).rows[0];
    throw new HttpError(409, known?.used_at ? t('Sign-in link already used') : t('Sign-in link expired'), known?.used_at ? 'link_used' : 'link_expired');
  }
  const c = (await q.query(`SELECT id, email FROM customers WHERE id=$1`, [row.customer_id])).rows[0];
  return { customer_id: c.id, customer_email: c.email, staff: p.staff as { name: string; email: string }, reason: row.reason as string, staff_id: row.staff_id as number | null };
}
