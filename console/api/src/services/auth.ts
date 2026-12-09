/**
 * Staff sign-in: one-time code by e-mail (first factor), then a mandatory second factor (TOTP or passkey).
 * A staff member without a second factor gets an "enrol" pre-session that only opens the enrolment routes.
 *
 * Session tokens are 256-bit random values; only their SHA-256 is stored (fast indexed lookup; a token has far
 * too much entropy for hashing speed to matter). Sign-in codes are 6 digits: keyed HMAC, 5 attempts, 10 minutes.
 */
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import type { Queryable } from '../db/index.js';
import { audit } from '../lib/audit.js';
import { randomToken, sha256 } from '../lib/crypto.js';
import { HttpError } from '../lib/http.js';
import { templates, type Mailer } from './mail.js';
import { t } from '../lib/i18n.js';

export type Stage = 'mfa' | 'enrol' | 'full';
export const PRE_SESSION_MINUTES = 10;
export const EMAIL_CODE = { ttlMinutes: 10, maxAttempts: 5, resendSeconds: 60, perAddressHour: 10, perIp: 10, perIpWindowSeconds: 900, failuresPerIp: 30 };
export const MFA_LIMITS = { perSession: 5, perStaff: 10, windowSeconds: 900 };

// ---------------------------------------------------------------- throttling
async function overLimit(q: Queryable, kind: string, key: string, max: number, windowSeconds: number) {
  const n = Number((await q.query(`SELECT count(*)::int AS n FROM auth_throttle WHERE kind=$1 AND key=$2 AND at > now() - ($3 || ' seconds')::interval`,
    [kind, key, String(windowSeconds)])).rows[0].n);
  return n >= max;
}
export const hit = (q: Queryable, kind: string, key: string) => q.query(`INSERT INTO auth_throttle (kind, key) VALUES ($1,$2)`, [kind, key]);

export async function throttle(q: Queryable, kind: string, key: string, max: number, windowSeconds: number) {
  if (await overLimit(q, kind, key, max, windowSeconds)) throw new HttpError(429, t('Too many attempts: try again in a few minutes'), 'rate_limited');
  await hit(q, kind, key);
}

// ---------------------------------------------------------------- sessions
export async function createSession(q: Queryable, staffId: number, stage: Stage, ip: string | null, ua: string | null, ttlHours: number) {
  const token = randomToken(32);
  const csrf = randomToken(24);
  const minutes = stage === 'full' ? Math.round(ttlHours * 60) : PRE_SESSION_MINUTES;
  await q.query(`INSERT INTO staff_sessions (token_hash, staff_id, stage, csrf, ip, user_agent, expires_at) VALUES ($1,$2,$3,$4,$5,$6, now() + ($7 || ' minutes')::interval)`,
    [sha256(token), staffId, stage, csrf, ip, ua?.slice(0, 300) ?? null, String(minutes)]);
  if (stage === 'full') await q.query(`UPDATE staff SET last_login_at=now() WHERE id=$1`, [staffId]);
  return { token, csrf, stage };
}

/** Replaces a session by a new one (new token and CSRF value): used at every privilege change. */
export async function rotateSession(q: Queryable, oldToken: string, staffId: number, stage: Stage, ip: string | null, ua: string | null, ttlHours: number) {
  await q.query(`DELETE FROM staff_sessions WHERE token_hash=$1`, [sha256(oldToken)]);
  return createSession(q, staffId, stage, ip, ua, ttlHours);
}

export interface SessionInfo {
  tokenHash: string; stage: Stage; csrf: string; mfaFailures: number;
  staff: { id: number; email: string; name: string; role: any; totp: boolean; passkeys: number };
}

export async function loadSession(q: Queryable, token: string | undefined): Promise<SessionInfo | null> {
  if (!token || token.length > 100) return null;
  const r = (await q.query(
    `SELECT s.token_hash, s.stage, s.csrf, s.mfa_failures, s.last_seen_at, st.id, st.email, st.name, st.role, st.totp_confirmed,
            (SELECT count(*)::int FROM passkeys p WHERE p.staff_id=st.id) AS passkeys
       FROM staff_sessions s JOIN staff st ON st.id=s.staff_id
      WHERE s.token_hash=$1 AND s.expires_at > now() AND NOT st.disabled`, [sha256(token)])).rows[0];
  if (!r) return null;
  // Last activity is written at most once a minute.
  if (Date.now() - new Date(r.last_seen_at).getTime() > 60_000) await q.query(`UPDATE staff_sessions SET last_seen_at=now() WHERE token_hash=$1`, [r.token_hash]);
  return { tokenHash: r.token_hash, stage: r.stage, csrf: r.csrf, mfaFailures: r.mfa_failures,
    staff: { id: r.id, email: r.email, name: r.name, role: r.role, totp: !!r.totp_confirmed, passkeys: Number(r.passkeys) } };
}

export async function destroySession(q: Queryable, token: string) {
  await q.query(`DELETE FROM staff_sessions WHERE token_hash=$1`, [sha256(token)]);
}

// ---------------------------------------------------------------- e-mail code
const codeHash = (key: Buffer, staffId: number, code: string) => createHmac('sha256', key).update(`console-login-code:${staffId}:${code}`).digest();
const addressKey = (email: string) => sha256(`addr:${email.trim().toLowerCase()}`);

/** Same answer whether or not the address has an account; unknown addresses go through the same limits. */
export async function requestCode(q: Queryable, mailer: Mailer, appKey: Buffer, email: string, ip: string | null) {
  const ipKey = ip ?? 'unknown';
  const addr = addressKey(email);
  await q.query(`DELETE FROM auth_throttle WHERE at < now() - interval '1 day'`);
  if (await overLimit(q, 'code_ip', ipKey, EMAIL_CODE.perIp, EMAIL_CODE.perIpWindowSeconds)) throw new HttpError(429, t('Too many requests from this address: try again in a few minutes'), 'rate_limited');
  if (await overLimit(q, 'code_addr', addr, 1, EMAIL_CODE.resendSeconds)) throw new HttpError(429, t('A code was just requested: wait a minute before asking for another one'), 'rate_limited');
  if (await overLimit(q, 'code_addr', addr, EMAIL_CODE.perAddressHour, 3600)) throw new HttpError(429, t('Too many codes requested for this address: try again later'), 'rate_limited');
  await hit(q, 'code_ip', ipKey);
  await hit(q, 'code_addr', addr);
  const staff = (await q.query(`SELECT * FROM staff WHERE lower(email)=lower($1) AND NOT disabled`, [email.trim()])).rows[0];
  if (!staff) { await audit(q, { system: 'auth', ip }, 'auth.code_unknown_address', null, { email: email.trim().toLowerCase() }); return; }
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  await q.query(`DELETE FROM login_codes WHERE staff_id=$1 AND used_at IS NULL`, [staff.id]);
  await q.query(`INSERT INTO login_codes (staff_id, code_hash, ip) VALUES ($1,$2,$3)`, [staff.id, codeHash(appKey, staff.id, code).toString('hex'), ip]);
  await mailer.send({ to: staff.email, ...templates.loginCode(staff.name, code) });
  await audit(q, { id: staff.id, email: staff.email, name: staff.name, role: staff.role, ip }, 'auth.code_sent', `staff:${staff.id}`);
}

/** Checks the e-mail code. Each check uses one of its 5 attempts; success consumes it. Returns the staff row. */
export async function verifyCode(q: Queryable, appKey: Buffer, email: string, code: string, ip: string | null) {
  const ipKey = ip ?? 'unknown';
  if (await overLimit(q, 'code_fail_ip', ipKey, EMAIL_CODE.failuresPerIp, EMAIL_CODE.perIpWindowSeconds)) throw new HttpError(429, t('Too many attempts from this address: try again in a few minutes'), 'rate_limited');
  const staff = (await q.query(`SELECT * FROM staff WHERE lower(email)=lower($1) AND NOT disabled`, [email.trim()])).rows[0];
  const fail = async (reason: string): Promise<never> => {
    await hit(q, 'code_fail_ip', ipKey);
    await audit(q, staff ? { id: staff.id, email: staff.email, name: staff.name, role: staff.role, ip } : { system: 'auth', ip }, 'auth.code_failed', staff ? `staff:${staff.id}` : null, { reason });
    throw new HttpError(401, t('Invalid or expired code'), 'invalid_code');
  };
  const digits = code.replace(/\s/g, '');
  if (!staff) return fail('unknown');
  if (!/^\d{6}$/.test(digits)) return fail('format');
  const row = (await q.query(
    `UPDATE login_codes SET attempts=attempts+1
      WHERE id=(SELECT id FROM login_codes WHERE staff_id=$1 AND used_at IS NULL ORDER BY id DESC LIMIT 1)
        AND attempts < $2 AND created_at > now() - ($3 || ' minutes')::interval RETURNING id, code_hash, attempts`,
    [staff.id, EMAIL_CODE.maxAttempts, String(EMAIL_CODE.ttlMinutes)])).rows[0];
  if (!row) return fail('expired');
  if (!timingSafeEqual(Buffer.from(row.code_hash, 'hex'), codeHash(appKey, staff.id, digits))) return fail('mismatch');
  if (!(await q.query(`UPDATE login_codes SET used_at=now() WHERE id=$1 AND used_at IS NULL RETURNING id`, [row.id])).rows.length) return fail('used');
  return staff;
}
