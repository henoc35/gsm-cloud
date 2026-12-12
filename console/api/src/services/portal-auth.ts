/**
 * Customer sign-in to the portal: one-time code by e-mail, then a portal session (cookie nvc_session).
 * Same building blocks as the staff sign-in (keyed HMAC codes, 5 attempts, 10 minutes, hashed session tokens),
 * kept in separate tables so that a customer session can never open a staff route.
 */
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import type { Queryable } from '../db/index.js';
import { audit } from '../lib/audit.js';
import { randomToken, sha256 } from '../lib/crypto.js';
import { HttpError } from '../lib/http.js';
import { t } from '../lib/i18n.js';
import { EMAIL_CODE, hit, throttle } from './auth.js';
import { templates, type Mailer } from './mail.js';

export const PORTAL_COOKIE = 'nvc_session';
export const PORTAL_SESSION_DAYS = 14;

const codeHash = (key: Buffer, customerId: number, code: string) => createHmac('sha256', key).update(`portal-login-code:${customerId}:${code}`).digest();
const addressKey = (email: string) => sha256(`portal-addr:${email.trim().toLowerCase()}`);

/** Customers who may sign in: every status but closed. */
const findCustomer = async (q: Queryable, email: string) =>
  (await q.query(`SELECT * FROM customers WHERE lower(email)=lower($1) AND status <> 'closed'`, [email.trim()])).rows[0];

/**
 * Sends a sign-in code. Same answer whether or not the address has an account; unknown addresses go through the
 * same limits. `welcome` changes the wording for the first code after sign-up.
 */
export async function requestPortalCode(q: Queryable, mailer: Mailer, appKey: Buffer, email: string, ip: string | null, loginUrl: string, welcome = false) {
  const ipKey = ip ?? 'unknown';
  const addr = addressKey(email);
  await q.query(`DELETE FROM auth_throttle WHERE at < now() - interval '1 day'`);
  await throttle(q, 'pcode_ip', ipKey, EMAIL_CODE.perIp, EMAIL_CODE.perIpWindowSeconds);
  const recent = Number((await q.query(`SELECT count(*)::int AS n FROM auth_throttle WHERE kind='pcode_addr' AND key=$1 AND at > now() - interval '60 seconds'`, [addr])).rows[0].n);
  if (recent >= 1) throw new HttpError(429, t('A code was just requested: wait a minute before asking for another one'), 'rate_limited');
  await throttle(q, 'pcode_addr', addr, EMAIL_CODE.perAddressHour, 3600);
  const c = await findCustomer(q, email);
  if (!c) { await audit(q, { system: 'portal', ip }, 'portal.code_unknown_address', null, { email: email.trim().toLowerCase() }); return; }
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  await q.query(`DELETE FROM customer_login_codes WHERE customer_id=$1 AND used_at IS NULL`, [c.id]);
  await q.query(`INSERT INTO customer_login_codes (customer_id, code_hash, ip) VALUES ($1,$2,$3)`, [c.id, codeHash(appKey, c.id, code).toString('hex'), ip]);
  await mailer.send({ to: c.email, ...(welcome ? templates.portalWelcome(c.name, code, loginUrl) : templates.portalLoginCode(c.name, code)) });
  await audit(q, { system: 'portal', ip }, 'portal.code_sent', `customer:${c.id}`);
}

/** Checks the e-mail code (5 attempts, 10 minutes, single use). Returns the customer row. */
export async function verifyPortalCode(q: Queryable, appKey: Buffer, email: string, code: string, ip: string | null) {
  const ipKey = ip ?? 'unknown';
  const failures = Number((await q.query(`SELECT count(*)::int AS n FROM auth_throttle WHERE kind='pcode_fail_ip' AND key=$1 AND at > now() - ($2 || ' seconds')::interval`,
    [ipKey, String(EMAIL_CODE.perIpWindowSeconds)])).rows[0].n);
  if (failures >= EMAIL_CODE.failuresPerIp) throw new HttpError(429, t('Too many attempts from this address: try again in a few minutes'), 'rate_limited');
  const c = await findCustomer(q, email);
  const fail = async (reason: string): Promise<never> => {
    await hit(q, 'pcode_fail_ip', ipKey);
    await audit(q, { system: 'portal', ip }, 'portal.code_failed', c ? `customer:${c.id}` : null, { reason });
    throw new HttpError(401, t('Invalid or expired code'), 'invalid_code');
  };
  const digits = code.replace(/\s/g, '');
  if (!c) return fail('unknown');
  if (!/^\d{6}$/.test(digits)) return fail('format');
  const row = (await q.query(
    `UPDATE customer_login_codes SET attempts=attempts+1
      WHERE id=(SELECT id FROM customer_login_codes WHERE customer_id=$1 AND used_at IS NULL ORDER BY id DESC LIMIT 1)
        AND attempts < $2 AND created_at > now() - ($3 || ' minutes')::interval RETURNING id, code_hash`,
    [c.id, EMAIL_CODE.maxAttempts, String(EMAIL_CODE.ttlMinutes)])).rows[0];
  if (!row) return fail('expired');
  if (!timingSafeEqual(Buffer.from(row.code_hash, 'hex'), codeHash(appKey, c.id, digits))) return fail('mismatch');
  if (!(await q.query(`UPDATE customer_login_codes SET used_at=now() WHERE id=$1 AND used_at IS NULL RETURNING id`, [row.id])).rows.length) return fail('used');
  return c;
}

export async function createPortalSession(q: Queryable, customerId: number, ip: string | null, ua: string | null) {
  const token = randomToken(32);
  const csrf = randomToken(24);
  await q.query(`INSERT INTO customer_sessions (token_hash, customer_id, csrf, ip, user_agent, expires_at) VALUES ($1,$2,$3,$4,$5, now() + ($6 || ' days')::interval)`,
    [sha256(token), customerId, csrf, ip, ua?.slice(0, 300) ?? null, String(PORTAL_SESSION_DAYS)]);
  await q.query(`UPDATE customers SET last_login_at=now() WHERE id=$1`, [customerId]);
  return { token, csrf };
}

export interface PortalSession { tokenHash: string; csrf: string; customerId: number }

export async function loadPortalSession(q: Queryable, token: string | undefined): Promise<PortalSession | null> {
  if (!token || token.length > 100) return null;
  const r = (await q.query(
    `SELECT s.token_hash, s.csrf, s.customer_id, s.last_seen_at FROM customer_sessions s JOIN customers c ON c.id=s.customer_id
      WHERE s.token_hash=$1 AND s.expires_at > now() AND c.status <> 'closed'`, [sha256(token)])).rows[0];
  if (!r) return null;
  if (Date.now() - new Date(r.last_seen_at).getTime() > 60_000) await q.query(`UPDATE customer_sessions SET last_seen_at=now() WHERE token_hash=$1`, [r.token_hash]);
  return { tokenHash: r.token_hash, csrf: r.csrf, customerId: r.customer_id };
}

export async function destroyPortalSession(q: Queryable, token: string) {
  await q.query(`DELETE FROM customer_sessions WHERE token_hash=$1`, [sha256(token)]);
}
