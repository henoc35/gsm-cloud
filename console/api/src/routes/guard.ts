import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Actor, Role } from '../lib/audit.js';
import { HttpError, forbidden } from '../lib/http.js';
import type { SessionInfo } from '../services/auth.js';
import { t } from '../lib/i18n.js';

declare module 'fastify' {
  interface FastifyRequest {
    sess: SessionInfo | null;
    sessToken: string | null;
    rawBody?: Buffer;
  }
}

export const SESSION_COOKIE = 'gsmc_session';

/**
 * Who may do what. owner may do everything; readonly only reads. Routes not listed here only need a signed-in
 * staff member (reads).
 */
export const PERM = {
  notes: ['owner', 'admin', 'support'],
  impersonate: ['owner', 'admin', 'support'],
  customerWrite: ['owner', 'admin'],
  customerClose: ['owner', 'admin'],
  credit: ['owner', 'finance'],
  plans: ['owner', 'admin'],
  subscriptions: ['owner', 'admin', 'finance'],
  cancelNow: ['owner', 'finance'],
  invoiceWrite: ['owner', 'finance'],
  refund: ['owner', 'finance'],
  panels: ['owner', 'admin'],
  licences: ['owner', 'admin'],
  staff: ['owner'],
  audit: ['owner', 'admin'],
  settingsRead: ['owner', 'admin', 'finance'],
  settingsWrite: ['owner', 'admin'],
  alerts: ['owner', 'admin', 'support', 'finance'],
} satisfies Record<string, Role[]>;

/** A fully signed-in staff member (second factor done), optionally with one of the given roles. */
export function staff(req: FastifyRequest, roles?: readonly Role[]): Actor {
  const s = req.sess;
  if (!s) throw new HttpError(401, t('Not signed in'), 'unauthenticated');
  if (s.stage !== 'full') throw new HttpError(401, s.stage === 'enrol' ? t('Set up a second factor first') : t('Second factor required'), s.stage === 'enrol' ? 'mfa_enrolment_required' : 'mfa_required');
  if (roles && !roles.includes(s.staff.role)) throw forbidden();
  return { id: s.staff.id, email: s.staff.email, name: s.staff.name, role: s.staff.role, ip: req.ip };
}

export const idParam = z.object({ id: z.coerce.number().int().positive().max(2_147_483_647) });
export const params = <T extends z.ZodRawShape>(req: FastifyRequest, shape: T) => z.object(shape).parse(req.params);
export const id = (req: FastifyRequest) => idParam.parse(req.params).id;

export function setSessionCookie(reply: FastifyReply, token: string, secure: boolean, maxAgeSeconds: number) {
  reply.setCookie(SESSION_COOKIE, token, { path: '/', httpOnly: true, sameSite: 'strict', secure, maxAge: maxAgeSeconds });
}
export function clearSessionCookie(reply: FastifyReply, secure: boolean) {
  reply.clearCookie(SESSION_COOKIE, { path: '/', httpOnly: true, sameSite: 'strict', secure });
}
