import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../context.js';
import { audit, type Actor } from '../lib/audit.js';
import { decryptSecret, encryptSecret, newTotpSecret, otpauthUrl, verifyTotp } from '../lib/crypto.js';
import { HttpError, conflict, notFound, unprocessable } from '../lib/http.js';
import {
  createSession, destroySession, hit, loadSession, MFA_LIMITS, PRE_SESSION_MINUTES, requestCode, rotateSession, throttle, verifyCode, type Stage,
} from '../services/auth.js';
import { templates } from '../services/mail.js';
import { loginOptions, registerPasskey, registrationOptions, relyingParty, secondFactorOptions, verifyPasskey } from '../services/passkeys.js';
import { clearSessionCookie, id, setSessionCookie, staff } from './guard.js';

const email = z.string().trim().toLowerCase().email().max(254);
// WebAuthn JSON is checked by @simplewebauthn itself; only its outer shape is checked here.
const credentialJson = z.object({ id: z.string().min(1).max(1024), rawId: z.string().max(1024), type: z.string().max(40), response: z.record(z.string(), z.any()) }).passthrough();

export function registerAuth(app: FastifyInstance, ctx: Ctx) {
  const { db, cfg } = ctx;
  const rp = relyingParty(cfg.publicUrl, cfg.appKey);

  const meBody = (s: { id: number; email: string; name: string; role: string; totp: boolean; passkeys: number }, csrf: string, stage: Stage) => ({
    staff: { id: s.id, email: s.email, name: s.name, role: s.role, mfa: { totp: s.totp, passkeys: s.passkeys } }, csrf, stage,
  });

  /** Opens a session of the given stage (replacing the current one, if any) and returns /me's body. */
  async function open(req: FastifyRequest, reply: FastifyReply, staffId: number, stage: Stage) {
    const ua = (req.headers['user-agent'] as string | undefined) ?? null;
    const s = req.sessToken
      ? await rotateSession(db, req.sessToken, staffId, stage, req.ip, ua, cfg.sessionTtlHours)
      : await createSession(db, staffId, stage, req.ip, ua, cfg.sessionTtlHours);
    setSessionCookie(reply, s.token, cfg.cookieSecure, stage === 'full' ? Math.round(cfg.sessionTtlHours * 3600) : PRE_SESSION_MINUTES * 60);
    const info = (await loadSession(db, s.token))!;
    return meBody(info.staff, s.csrf, stage);
  }

  const actorOf = (req: FastifyRequest): Actor => {
    const s = req.sess!.staff;
    return { id: s.id, email: s.email, name: s.name, role: s.role, ip: req.ip };
  };
  const enrolOrFull = (req: FastifyRequest) => {
    if (!req.sess || req.sess.stage === 'mfa') throw new HttpError(401, 'Non connecté', 'unauthenticated');
    return req.sess;
  };

  // ---------------------------------------------------------------- e-mail code
  app.post('/api/auth/login/start', async (req, reply) => {
    const b = z.object({ email }).parse(req.body);
    await requestCode(db, ctx.mailer, cfg.appKey, b.email, req.ip);
    return reply.code(204).send();
  });

  app.post('/api/auth/login/verify', async (req, reply) => {
    const b = z.object({ email, code: z.string().max(20) }).parse(req.body);
    const st = await verifyCode(db, cfg.appKey, b.email, b.code, req.ip);
    const passkeys = Number((await db.query(`SELECT count(*)::int AS n FROM passkeys WHERE staff_id=$1`, [st.id])).rows[0].n);
    const methods = [...(st.totp_confirmed ? ['totp'] : []), ...(passkeys ? ['passkey'] : [])];
    // The second factor is mandatory: without one, the pre-session only allows enrolment.
    const stage: Stage = methods.length ? 'mfa' : 'enrol';
    const me = await open(req, reply, st.id, stage);
    await audit(db, { id: st.id, email: st.email, name: st.name, role: st.role, ip: req.ip }, 'auth.code_verified', `staff:${st.id}`, { stage });
    return { mfa: (methods[0] ?? null) as 'totp' | 'passkey' | null, methods, enrol_required: stage === 'enrol', csrf: me.csrf };
  });

  // ---------------------------------------------------------------- second factor at sign-in
  async function mfaFailure(req: FastifyRequest, reply: FastifyReply, what: string): Promise<never> {
    const s = req.sess!;
    await hit(db, 'mfa_fail_staff', String(s.staff.id));
    const n = (await db.query(`UPDATE staff_sessions SET mfa_failures=mfa_failures+1 WHERE token_hash=$1 RETURNING mfa_failures`, [s.tokenHash])).rows[0]?.mfa_failures ?? MFA_LIMITS.perSession;
    await audit(db, actorOf(req), 'auth.mfa_failed', `staff:${s.staff.id}`, { method: what, failures: n });
    if (n >= MFA_LIMITS.perSession) {
      await db.query(`DELETE FROM staff_sessions WHERE token_hash=$1`, [s.tokenHash]);
      clearSessionCookie(reply, cfg.cookieSecure);
      throw new HttpError(401, 'Trop d\'essais : recommencez la connexion', 'mfa_locked');
    }
    throw new HttpError(401, what === 'totp' ? 'Code de double authentification incorrect' : 'Clé d\'accès refusée', 'invalid_second_factor');
  }

  app.post('/api/auth/login/totp', async (req, reply) => {
    const b = z.object({ code: z.string().max(20) }).parse(req.body);
    const s = req.sess;
    if (!s || s.stage !== 'mfa') throw new HttpError(401, 'Recommencez la connexion', 'unauthenticated');
    await throttle(db, 'mfa_staff', String(s.staff.id), MFA_LIMITS.perStaff * 2, MFA_LIMITS.windowSeconds);
    const row = (await db.query(`SELECT totp_secret, totp_confirmed, totp_last_step FROM staff WHERE id=$1`, [s.staff.id])).rows[0];
    if (!row?.totp_confirmed) throw unprocessable('Double authentification par code non configurée pour ce compte');
    const step = verifyTotp(decryptSecret(cfg.appKey, row.totp_secret), b.code.replace(/\s/g, ''), ctx.now().getTime(), row.totp_last_step == null ? null : Number(row.totp_last_step));
    if (step === null) return mfaFailure(req, reply, 'totp');
    await db.query(`UPDATE staff SET totp_last_step=$2 WHERE id=$1`, [s.staff.id, step]);
    const me = await open(req, reply, s.staff.id, 'full');
    await audit(db, actorOf(req), 'auth.login', `staff:${s.staff.id}`, { method: 'email_code+totp' });
    return me;
  });

  app.post('/api/auth/passkey/options', async (req) => {
    if (req.sess?.stage === 'mfa') return secondFactorOptions(db, rp, req.sess.staff.id);
    await throttle(db, 'passkey_options_ip', req.ip ?? 'unknown', 60, 900);
    return loginOptions(db, rp);
  });

  app.post('/api/auth/passkey/verify', async (req, reply) => {
    const b = z.object({ response: credentialJson }).parse(req.body);
    if (req.sess?.stage === 'mfa') {
      const s = req.sess;
      try { await verifyPasskey(db, rp, b.response as any, 'second_factor', s.staff.id); } catch (e) {
        if (e instanceof HttpError && e.code === 'challenge_expired') throw e;
        return mfaFailure(req, reply, 'passkey');
      }
      const me = await open(req, reply, s.staff.id, 'full');
      await audit(db, actorOf(req), 'auth.login', `staff:${s.staff.id}`, { method: 'email_code+passkey' });
      return me;
    }
    // Passwordless: a discoverable passkey with user verification counts as both factors.
    await throttle(db, 'passkey_verify_ip', req.ip ?? 'unknown', 30, 900);
    const { staff: st, passkey } = await verifyPasskey(db, rp, b.response as any, 'login', null);
    const me = await open(req, reply, st.id, 'full');
    await audit(db, { id: st.id, email: st.email, name: st.name, role: st.role, ip: req.ip }, 'auth.login', `staff:${st.id}`, { method: 'passkey', passkey: passkey.name });
    return me;
  });

  // ---------------------------------------------------------------- session
  app.get('/api/auth/me', async (req) => {
    const s = req.sess;
    if (!s) throw new HttpError(401, 'Non connecté', 'unauthenticated');
    return meBody(s.staff, s.csrf, s.stage);
  });

  app.post('/api/auth/logout', async (req, reply) => {
    if (req.sessToken) {
      if (req.sess) await audit(db, actorOf(req), 'auth.logout', `staff:${req.sess.staff.id}`);
      await destroySession(db, req.sessToken);
    }
    clearSessionCookie(reply, cfg.cookieSecure);
    return reply.code(204).send();
  });

  // ---------------------------------------------------------------- TOTP
  app.post('/api/auth/totp/setup', async (req) => {
    const s = enrolOrFull(req);
    const row = (await db.query(`SELECT totp_confirmed FROM staff WHERE id=$1`, [s.staff.id])).rows[0];
    if (row.totp_confirmed) throw conflict('La double authentification par code est déjà active');
    const secret = newTotpSecret();
    await db.query(`UPDATE staff SET totp_secret=$2, totp_last_step=NULL WHERE id=$1`, [s.staff.id, encryptSecret(cfg.appKey, secret)]);
    await audit(db, actorOf(req), 'auth.totp_setup', `staff:${s.staff.id}`);
    return { secret, otpauth_url: otpauthUrl(s.staff.email, secret) };
  });

  app.post('/api/auth/totp/enable', async (req, reply) => {
    const s = enrolOrFull(req);
    const b = z.object({ code: z.string().max(20) }).parse(req.body);
    await throttle(db, 'totp_enable_staff', String(s.staff.id), 10, 900);
    const row = (await db.query(`SELECT totp_secret, totp_confirmed FROM staff WHERE id=$1`, [s.staff.id])).rows[0];
    if (row.totp_confirmed) throw conflict('La double authentification par code est déjà active');
    if (!row.totp_secret) throw unprocessable('Commencez par la configuration (totp/setup)');
    const step = verifyTotp(decryptSecret(cfg.appKey, row.totp_secret), b.code.replace(/\s/g, ''), ctx.now().getTime());
    if (step === null) throw new HttpError(422, 'Code incorrect : vérifiez l\'heure de votre téléphone et réessayez', 'invalid_second_factor');
    await db.query(`UPDATE staff SET totp_confirmed=TRUE, totp_last_step=$2 WHERE id=$1`, [s.staff.id, step]);
    await audit(db, actorOf(req), 'auth.totp_enabled', `staff:${s.staff.id}`);
    await ctx.mailer.send({ to: s.staff.email, ...templates.factorAdded(s.staff.name, 'Une application d\'authentification') });
    return open(req, reply, s.staff.id, 'full');
  });

  app.post('/api/auth/totp/disable', async (req) => {
    const a = staff(req);
    const b = z.object({ code: z.string().max(20) }).parse(req.body);
    const row = (await db.query(`SELECT totp_secret, totp_confirmed, totp_last_step, (SELECT count(*)::int FROM passkeys WHERE staff_id=$1) AS passkeys FROM staff WHERE id=$1`, [a.id])).rows[0];
    if (!row.totp_confirmed) throw conflict('La double authentification par code n\'est pas active');
    if (Number(row.passkeys) < 1) throw unprocessable('Le second facteur est obligatoire : ajoutez une clé d\'accès avant de désactiver le code', 'last_factor');
    await throttle(db, 'totp_disable_staff', String(a.id), 10, 900);
    if (verifyTotp(decryptSecret(cfg.appKey, row.totp_secret), b.code.replace(/\s/g, ''), ctx.now().getTime(), row.totp_last_step == null ? null : Number(row.totp_last_step)) === null) {
      throw new HttpError(422, 'Code incorrect', 'invalid_second_factor');
    }
    await db.query(`UPDATE staff SET totp_secret=NULL, totp_confirmed=FALSE, totp_last_step=NULL WHERE id=$1`, [a.id]);
    await audit(db, a, 'auth.totp_disabled', `staff:${a.id}`);
    return { ok: true };
  });

  // ---------------------------------------------------------------- passkeys
  app.get('/api/auth/passkeys', async (req) => {
    const s = enrolOrFull(req);
    return (await db.query(`SELECT id, name, device_type, backed_up, created_at, last_used_at FROM passkeys WHERE staff_id=$1 ORDER BY id`, [s.staff.id])).rows;
  });

  app.post('/api/auth/passkeys/register/options', async (req) => {
    const s = enrolOrFull(req);
    return registrationOptions(db, rp, s.staff);
  });

  app.post('/api/auth/passkeys/register/verify', async (req, reply) => {
    const s = enrolOrFull(req);
    const b = z.object({ name: z.string().trim().max(60).default(''), response: credentialJson }).parse(req.body);
    const pk = await registerPasskey(db, rp, s.staff.id, b.name, b.response as any);
    await audit(db, actorOf(req), 'auth.passkey_added', `staff:${s.staff.id}`, { passkey: pk.name });
    await ctx.mailer.send({ to: s.staff.email, ...templates.factorAdded(s.staff.name, `La clé d'accès « ${pk.name} »`) });
    if (s.stage === 'enrol') return { passkey: pk, ...(await open(req, reply, s.staff.id, 'full')) };
    return { passkey: pk };
  });

  app.delete('/api/auth/passkeys/:id', async (req, reply) => {
    const a = staff(req);
    const pid = id(req);
    const pk = (await db.query(`SELECT id, name FROM passkeys WHERE id=$1 AND staff_id=$2`, [pid, a.id])).rows[0];
    if (!pk) throw notFound('Clé d\'accès');
    const row = (await db.query(`SELECT totp_confirmed, (SELECT count(*)::int FROM passkeys WHERE staff_id=$1) AS n FROM staff WHERE id=$1`, [a.id])).rows[0];
    if (!row.totp_confirmed && Number(row.n) <= 1) throw unprocessable('Dernier second facteur : activez le code ou ajoutez une autre clé avant de supprimer celle-ci', 'last_factor');
    await db.query(`DELETE FROM passkeys WHERE id=$1`, [pk.id]);
    await audit(db, a, 'auth.passkey_removed', `staff:${a.id}`, { passkey: pk.name });
    return reply.code(204).send();
  });
}
