import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import fstatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { z, ZodError } from 'zod';
import { loadConfig, type Config } from './config.js';
import type { Ctx } from './context.js';
import { migrate, openDb } from './db/index.js';
import { safeEqual } from './lib/crypto.js';
import { HttpError } from './lib/http.js';
import { buildProviders, type FetchFn, type Providers } from './providers/index.js';
import { registerAdmin } from './routes/admin.js';
import { registerAuth } from './routes/auth.js';
import { registerBilling } from './routes/billing.js';
import { registerCustomers } from './routes/customers.js';
import { SESSION_COOKIE } from './routes/guard.js';
import { registerInfra } from './routes/infra.js';
import { registerIngest } from './routes/ingest.js';
import { registerLicences } from './routes/licences.js';
import { registerPortal } from './routes/portal.js';
import { registerWebhooks } from './routes/webhooks.js';
import { loadSession } from './services/auth.js';
import { loadPortalSession, PORTAL_COOKIE } from './services/portal-auth.js';
import { OutboxMailer, smtpMailer, type Mailer } from './services/mail.js';
import { t } from './lib/i18n.js';

export interface BuildOptions {
  cfg?: Partial<Config>;
  mailer?: Mailer;
  providers?: Providers;
  fetch?: FetchFn;
  now?: () => Date;
  logger?: boolean;
  env?: NodeJS.ProcessEnv;
}

// Validation messages in French (shown as-is in the interface).
z.config(z.locales.fr());

/** Paths without a staff session: provider webhooks, panel ingestion, and the first sign-in steps. */
const NO_CSRF = [/^\/api\/webhooks\//, /^\/api\/ingest\//, /^\/api\/auth\/login\/(start|verify)$/, /^\/api\/portal\/(signup|login\/start|login\/verify)$/];
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
/** Pages of the customer portal (served from portal.html); every other page is the staff console. */
const PORTAL_PATHS = /^\/(signup|login|app)(\/|$)/;
const hostOf = (req: { headers: Record<string, unknown> }) => String(req.headers.host ?? '').split(':')[0].toLowerCase();

/** Small fixed-window limiter in memory (one process). Auth endpoints also have per-account limits in the database. */
function limiter(max: number, windowMs: number) {
  const hits = new Map<string, { n: number; reset: number }>();
  return (key: string) => {
    const now = Date.now();
    if (hits.size > 50_000) hits.clear();
    const h = hits.get(key);
    if (!h || h.reset < now) { hits.set(key, { n: 1, reset: now + windowMs }); return true; }
    h.n++;
    return h.n <= max;
  };
}

const FASTIFY_ERRORS: Record<number, string> = {
  400: t('Invalid request'), 404: t('Not found'), 405: t('Method not allowed'), 413: t('Request too large'), 415: t('Unsupported content type'), 429: t('Too many requests'),
};

export async function buildApp(opts: BuildOptions = {}): Promise<{ app: FastifyInstance; ctx: Ctx }> {
  const env = opts.env ?? process.env;
  const cfg: Config = { ...loadConfig(env), ...opts.cfg };
  const db = await openDb(cfg.databaseUrl);
  await migrate(db);
  const ctx: Ctx = {
    db, cfg,
    mailer: opts.mailer ?? (cfg.smtpUrl ? smtpMailer(cfg.smtpUrl, cfg.mailFrom) : new OutboxMailer(cfg.mailOutbox)),
    providers: opts.providers ?? buildProviders({ env, fetch: opts.fetch, fake: cfg.fakePayments }),
    now: opts.now ?? (() => new Date()),
  };

  const app = Fastify({
    // Only method, path and client address are logged: never query strings, headers, cookies or bodies.
    logger: opts.logger ? { serializers: { req: (r: any) => ({ method: r.method, url: String(r.url).split('?')[0], ip: r.ip }) } } : false,
    trustProxy: env.TRUST_PROXY ?? 'loopback,linklocal,uniquelocal',
    bodyLimit: 1024 * 1024,
  });
  await app.register(cookie);
  app.decorateRequest('sess', null);
  app.decorateRequest('sessToken', null);
  app.decorateRequest('portal', null);
  app.decorateRequest('portalToken', null);

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof HttpError) return reply.code(err.status).send({ error: err.message, code: err.code, ...(err.details ? { details: err.details } : {}) });
    if (err instanceof ZodError) {
      return reply.code(422).send({ error: t('Invalid data'), code: 'validation_failed', details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
    }
    const status = (err as any).statusCode;
    if (status && status < 500) return reply.code(status).send({ error: FASTIFY_ERRORS[status] ?? t('Request refused'), code: status === 413 ? 'payload_too_large' : 'bad_request' });
    // The message of an unexpected error may quote data: only its class is logged.
    req.log.error({ err: { type: (err as Error)?.name } }, 'internal error');
    return reply.code(500).send({ error: t('Internal error'), code: 'internal_error' });
  });

  const authLimit = limiter(60, 60_000);
  const apiLimit = limiter(600, 60_000);
  app.addHook('onRequest', async (req, reply) => {
    const path = req.url.split('?')[0];
    if (!path.startsWith('/api/')) {
      // On the portal host, the home page is the customer area (the console's index.html is never served there).
      if (cfg.portalHost && hostOf(req) === cfg.portalHost && (path === '/' || path === '/index.html')) return reply.redirect('/app');
      return;
    }
    const ip = req.ip ?? 'unknown';
    if (!apiLimit(ip) || (path.startsWith('/api/auth/') && !authLimit(ip))) throw new HttpError(429, t('Too many requests: try again in a minute'), 'rate_limited');
    if (path.startsWith('/api/webhooks/') || path.startsWith('/api/ingest/') || path === '/api/health') return;
    // Customer portal: its own session cookie and CSRF value; the staff session is never loaded there.
    if (path.startsWith('/api/portal/')) {
      if (!apiLimit(`portal:${ip}`) || (/^\/api\/portal\/(signup|login\/)/.test(path) && !authLimit(ip))) throw new HttpError(429, t('Too many requests: try again in a minute'), 'rate_limited');
      const ptoken = req.cookies?.[PORTAL_COOKIE];
      if (ptoken) { req.portalToken = ptoken; req.portal = await loadPortalSession(db, ptoken); }
      if (!SAFE_METHODS.has(req.method) && req.portal && !NO_CSRF.some((r) => r.test(path))) {
        const h = req.headers['x-csrf'];
        if (typeof h !== 'string' || !safeEqual(h, req.portal.csrf)) throw new HttpError(403, t('Missing or invalid CSRF token: reload the page'), 'csrf_failed');
      }
      return;
    }
    // The portal host only serves the portal: staff routes are not reachable there.
    if (cfg.portalHost && hostOf(req) === cfg.portalHost) throw new HttpError(404, t('Not found'), 'not_found');
    const token = req.cookies?.[SESSION_COOKIE];
    if (token) {
      req.sessToken = token;
      req.sess = await loadSession(db, token);
    }
    if (!SAFE_METHODS.has(req.method) && req.sess && !NO_CSRF.some((r) => r.test(path))) {
      const h = req.headers['x-csrf'];
      if (typeof h !== 'string' || !safeEqual(h, req.sess.csrf)) throw new HttpError(403, t('Missing or invalid CSRF token: reload the page'), 'csrf_failed');
    }
  });

  app.addHook('onSend', async (req, reply, payload) => {
    reply.header('x-content-type-options', 'nosniff');
    reply.header('referrer-policy', 'same-origin');
    reply.header('x-frame-options', 'DENY');
    if (req.url.startsWith('/api/')) { if (!reply.hasHeader('cache-control')) reply.header('cache-control', 'no-store'); }
    else reply.header('content-security-policy', "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
    if (cfg.cookieSecure) reply.header('strict-transport-security', 'max-age=31536000; includeSubDomains');
    return payload;
  });

  registerAdmin(app, ctx);
  registerAuth(app, ctx);
  registerCustomers(app, ctx);
  registerBilling(app, ctx);
  registerInfra(app, ctx);
  registerLicences(app, ctx);
  registerIngest(app, ctx);
  registerPortal(app, ctx);
  await registerWebhooks(app, ctx);

  // One process serves the API and the built web console (single-page app) when present.
  if (existsSync(join(cfg.webDist, 'index.html'))) {
    await app.register(fstatic, {
      root: cfg.webDist, wildcard: true,
      // res is a Fastify reply or a raw response depending on the code path.
      setHeaders: (res: any, path: string) => (typeof res.header === 'function' ? res.header.bind(res) : res.setHeader.bind(res))('cache-control', path.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'),
    });
  }
  app.setNotFoundHandler((req, reply) => {
    const path = req.url.split('?')[0];
    if (path.startsWith('/api/') || req.method !== 'GET' || !existsSync(join(cfg.webDist, 'index.html'))) return reply.code(404).send({ error: t('Not found'), code: 'not_found' });
    // A missing asset is a 404, never the HTML page (avoids MIME errors after a deploy).
    if (path.startsWith('/assets/') || /\.[a-z0-9]{2,5}$/i.test(path)) return reply.code(404).send({ error: t('Not found'), code: 'not_found' });
    const portal = PORTAL_PATHS.test(path) || (!!cfg.portalHost && hostOf(req) === cfg.portalHost);
    const page = portal && existsSync(join(cfg.webDist, 'portal.html')) ? 'portal.html' : 'index.html';
    return reply.header('cache-control', 'no-cache').type('text/html; charset=utf-8').sendFile(page);
  });

  app.addHook('onClose', async () => { await db.close(); });
  return { app, ctx };
}
