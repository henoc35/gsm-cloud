import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { buildApp, type BuildOptions } from '../app.js';
import type { Ctx } from '../context.js';
import type { Role } from '../lib/audit.js';
import { currentStep, encryptSecret, newTotpSecret, totp } from '../lib/crypto.js';
import { FakeProvider } from '../providers/fake.js';
import { buildProviders } from '../providers/index.js';
import { MemoryMailer } from '../services/mail.js';

export const T0 = new Date('2026-11-29T10:00:00.000Z');

export interface TestApp {
  app: FastifyInstance; ctx: Ctx; mailer: MemoryMailer; fake: FakeProvider;
  clock: { now: Date; advance(ms: number): void; set(d: Date): void };
}

export async function makeApp(opts: Omit<BuildOptions, 'cfg'> & { cfg?: BuildOptions['cfg'] } = {}): Promise<TestApp> {
  const mailer = new MemoryMailer();
  const clock = { now: new Date(T0), advance(ms: number) { this.now = new Date(this.now.getTime() + ms); }, set(d: Date) { this.now = new Date(d); } };
  const env = opts.env ?? {};
  const providers = opts.providers ?? buildProviders({ env, fetch: opts.fetch, fake: true });
  const { app, ctx } = await buildApp({
    ...opts, env, mailer, providers, now: () => clock.now,
    cfg: { databaseUrl: 'pglite:memory', publicUrl: 'https://console.test', cookieSecure: true, webDist: '/nonexistent', jobs: false, fakePayments: true, ...opts.cfg },
  });
  return { app, ctx, mailer, fake: providers.fake as FakeProvider, clock };
}

let ipSeq = 1;
export const nextIp = () => `10.1.${Math.floor(ipSeq / 250)}.${(ipSeq++ % 250) + 1}`;

export async function createStaff(t: TestApp, role: Role, opts: { email?: string; totp?: boolean } = {}) {
  const email = opts.email ?? `${role}-${Math.random().toString(36).slice(2, 8)}@staff.test`;
  const secret = newTotpSecret();
  const withTotp = opts.totp !== false;
  const r = (await t.ctx.db.query(`INSERT INTO staff (email, name, role, totp_secret, totp_confirmed) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
    [email, `${role} test`, role, withTotp ? encryptSecret(t.ctx.cfg.appKey, secret) : null, withTotp])).rows[0];
  return { id: r.id as number, email, secret };
}

export const cookieOf = (res: LightMyRequestResponse) => {
  const raw = res.headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const c = list.find((x) => x.startsWith('gsmc_session='));
  return c ? c.split(';')[0].slice('gsmc_session='.length) : null;
};

export interface Sess { cookie: string; csrf: string; ip: string; staffId: number; email: string; secret: string }

export const codeFrom = (mailer: MemoryMailer, email: string) => /(\d{6})/.exec(mailer.last(email)!.subject)![1];
export const totpNow = (t: TestApp, secret: string, offset = 0) => totp(secret, currentStep(t.clock.now.getTime()) + offset);

/** E-mail code then TOTP: a full session. */
export async function login(t: TestApp, who: { id: number; email: string; secret: string }): Promise<Sess> {
  const ip = nextIp();
  let r = await t.app.inject({ method: 'POST', url: '/api/auth/login/start', payload: { email: who.email }, remoteAddress: ip });
  if (r.statusCode !== 204) throw new Error(`login/start ${r.statusCode} ${r.body}`);
  r = await t.app.inject({ method: 'POST', url: '/api/auth/login/verify', payload: { email: who.email, code: codeFrom(t.mailer, who.email) }, remoteAddress: ip });
  if (r.statusCode !== 200) throw new Error(`login/verify ${r.statusCode} ${r.body}`);
  const pre = cookieOf(r)!;
  r = await t.app.inject({ method: 'POST', url: '/api/auth/login/totp', payload: { code: totpNow(t, who.secret) }, remoteAddress: ip, cookies: { gsmc_session: pre }, headers: { 'x-csrf': r.json().csrf } });
  if (r.statusCode !== 200) throw new Error(`login/totp ${r.statusCode} ${r.body}`);
  // Next TOTP use needs a new step (replay protection): move the clock.
  t.clock.advance(30_000);
  return { cookie: cookieOf(r)!, csrf: r.json().csrf, ip, staffId: who.id, email: who.email, secret: who.secret };
}

export async function as(t: TestApp, role: Role) {
  const s = await createStaff(t, role);
  return login(t, s);
}

export function req(t: TestApp, s: Sess | null, method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, payload?: unknown) {
  return t.app.inject({
    method, url, payload: payload as any, remoteAddress: s?.ip ?? nextIp(),
    cookies: s ? { gsmc_session: s.cookie } : undefined,
    headers: s && method !== 'GET' ? { 'x-csrf': s.csrf } : undefined,
  });
}

/** A customer with a panel (and its ingestion token), optionally a subscription on cloud-standard. */
export async function makeCustomer(t: TestApp, opts: { email?: string; status?: string; servers?: number; subscription?: boolean; provider?: string; currency?: 'USD' | 'XOF'; periodStart?: Date; periodEnd?: Date } = {}) {
  const db = t.ctx.db;
  const email = opts.email ?? `client-${Math.random().toString(36).slice(2, 8)}@client.test`;
  const c = (await db.query(`INSERT INTO customers (email, name, company, country, status, created_at) VALUES ($1,'Client Test','Test SARL','CI',$2,$3) RETURNING *`, [email, opts.status ?? 'active', t.clock.now])).rows[0];
  const p = (await db.query(`INSERT INTO panels (customer_id, url, status, region, created_at) VALUES ($1,$2,'running','af-west',$3) RETURNING *`, [c.id, `https://${c.id}.panel.test`, t.clock.now])).rows[0];
  const { issuePanelToken } = await import('../services/panels.js');
  const token = await issuePanelToken(db, p.id);
  for (let i = 0; i < (opts.servers ?? 0); i++) {
    await db.query(`INSERT INTO servers (customer_id, panel_id, external_id, name, status, last_seen_at) VALUES ($1,$2,$3,$4,'online',$5)`, [c.id, p.id, String(i + 1), `srv-${i + 1}`, t.clock.now]);
  }
  let sub: any = null;
  if (opts.subscription) {
    const code = opts.currency === 'XOF' ? 'cloud-standard-xof' : 'cloud-standard';
    if (code === 'cloud-standard-xof') await db.query(`INSERT INTO plans (code, name, base_cents, included_servers, extra_server_cents, currency) VALUES ('cloud-standard-xof','Cloud Standard (F CFA)',600000,3,120000,'XOF') ON CONFLICT DO NOTHING`);
    const plan = (await db.query(`SELECT * FROM plans WHERE code=$1`, [code])).rows[0];
    const start = opts.periodStart ?? new Date(t.clock.now.getTime() - 20 * 86_400_000);
    const end = opts.periodEnd ?? new Date(start.getTime() + 30 * 86_400_000);
    sub = (await db.query(`INSERT INTO subscriptions (customer_id, plan_id, status, servers_billed, amount_cents, currency, current_period_start, current_period_end, provider)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`, [c.id, plan.id, opts.status === 'trialing' ? 'trialing' : 'active', opts.servers ?? 0, plan.base_cents, plan.currency, start, end, opts.provider ?? 'fake'])).rows[0];
  }
  return { customer: c, panel: p, token, sub };
}

export function heartbeat(t: TestApp, token: string, body: unknown) {
  return t.app.inject({ method: 'POST', url: '/api/ingest/heartbeat', headers: { authorization: `Bearer ${token}` }, payload: body as any, remoteAddress: nextIp() });
}
