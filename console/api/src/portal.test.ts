import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runBilling } from './services/billing.js';
import { as, codeFrom, heartbeat, makeApp, nextIp, req, type Sess, type TestApp } from './test/helpers.js';

let t: TestApp;
let owner: Sess;
beforeAll(async () => {
  t = await makeApp();
  owner = await as(t, 'owner');
});
afterAll(async () => { await t.app.close(); });

interface Portal { cookie: string; csrf: string; ip: string }

const portalCookie = (res: LightMyRequestResponse) => {
  const raw = res.headers['set-cookie'];
  const c = (Array.isArray(raw) ? raw : raw ? [raw] : []).find((x) => x.startsWith('nvc_session='));
  return c ? c.split(';')[0].slice('nvc_session='.length) : null;
};

function preq(p: Portal | null, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: unknown, ip = p?.ip ?? nextIp()) {
  return t.app.inject({ method, url, payload: payload as any, remoteAddress: ip, cookies: p ? { nvc_session: p.cookie } : undefined, headers: p && method !== 'GET' ? { 'x-csrf': p.csrf } : undefined });
}

async function signup(email: string, extra: Record<string, unknown> = {}): Promise<Portal> {
  const ip = nextIp();
  const r = await preq(null, 'POST', '/api/portal/signup', { email, name: 'Awa Koné', company: 'Koné Digital', country: 'ci', accept_terms: true, ...extra }, ip);
  expect(r.statusCode).toBe(202);
  const v = await preq(null, 'POST', '/api/portal/login/verify', { email, code: codeFrom(t.mailer, email) }, ip);
  expect(v.statusCode).toBe(200);
  return { cookie: portalCookie(v)!, csrf: v.json().csrf, ip };
}

describe('customer sign-up', () => {
  it('creates the account with a trial on the cloud plan, then signs in with the e-mailed code', async () => {
    const p = await signup('awa@client.test');
    const mail = t.mailer.last('awa@client.test')!;
    expect(mail.subject).toMatch(/Bienvenue sur Navirack Cloud/);
    expect(mail.text).toContain('https://console.test/login');
    const me = (await preq(p, 'GET', '/api/portal/me')).json();
    expect(me.customer).toMatchObject({ email: 'awa@client.test', name: 'Awa Koné', company: 'Koné Digital', country: 'CI', status: 'trialing' });
    expect(me.subscription).toMatchObject({ status: 'trialing', plan: { code: 'cloud-standard' }, amount_cents: 1000, currency: 'USD', next_amount_cents: 1000 });
    expect(new Date(me.subscription.current_period_end).getTime() - t.clock.now.getTime()).toBe(14 * 86_400_000);
    // The staff console sees the new customer and its event.
    const list = (await req(t, owner, 'GET', '/api/customers?q=awa@client.test')).json();
    expect(list.items[0]).toMatchObject({ status: 'trialing', plan: { code: 'cloud-standard' } });
    const audit = (await req(t, owner, 'GET', '/api/audit?action=customer.signup')).json();
    expect(audit.items[0]).toMatchObject({ actor: 'system:portal', target: `customer:${me.customer.id}` });
  });

  it('validates the form and requires the terms', async () => {
    expect((await preq(null, 'POST', '/api/portal/signup', { email: 'x@client.test', name: 'X Y', accept_terms: false })).json().code).toBe('validation_failed');
    expect((await preq(null, 'POST', '/api/portal/signup', { email: 'pas-une-adresse', name: 'X Y', accept_terms: true })).statusCode).toBe(422);
    expect((await preq(null, 'POST', '/api/portal/signup', { email: 'y@client.test', name: 'Y Z', country: 'France', accept_terms: true })).statusCode).toBe(422);
  });

  it('does not reveal an existing account and does not create a duplicate', async () => {
    await signup('dup@client.test');
    await t.ctx.db.query(`DELETE FROM auth_throttle WHERE kind='pcode_addr'`);
    const before = t.mailer.sent.length;
    const r = await preq(null, 'POST', '/api/portal/signup', { email: 'DUP@client.test', name: 'Autre', accept_terms: true });
    expect(r.statusCode).toBe(202);
    // The existing customer gets an ordinary sign-in code.
    expect(t.mailer.sent.length).toBe(before + 1);
    expect(t.mailer.last('dup@client.test')!.subject).toMatch(/code de connexion/);
    expect(Number((await t.ctx.db.query(`SELECT count(*)::int AS n FROM customers WHERE lower(email)='dup@client.test'`)).rows[0].n)).toBe(1);
  });

  it('limits sign-ups per address', async () => {
    const ip = nextIp();
    const codes = [];
    for (let i = 0; i < 6; i++) codes.push((await preq(null, 'POST', '/api/portal/signup', { email: `burst${i}@client.test`, name: 'Burst', accept_terms: true }, ip)).statusCode);
    expect(codes.slice(0, 5)).toEqual([202, 202, 202, 202, 202]);
    expect(codes[5]).toBe(429);
  });
});

describe('customer sign-in', () => {
  it('rejects a wrong code, keeps the same answer for unknown addresses, and logs out', async () => {
    const p = await signup('koffi@client.test');
    await t.ctx.db.query(`DELETE FROM auth_throttle WHERE kind='pcode_addr'`);
    const ip = nextIp();
    expect((await preq(null, 'POST', '/api/portal/login/start', { email: 'koffi@client.test' }, ip)).statusCode).toBe(204);
    expect((await preq(null, 'POST', '/api/portal/login/start', { email: 'personne@client.test' }, ip)).statusCode).toBe(204);
    const good = codeFrom(t.mailer, 'koffi@client.test');
    const bad = good === '000000' ? '111111' : '000000';
    expect((await preq(null, 'POST', '/api/portal/login/verify', { email: 'koffi@client.test', code: bad }, ip)).json().code).toBe('invalid_code');
    const v = await preq(null, 'POST', '/api/portal/login/verify', { email: 'koffi@client.test', code: good }, ip);
    expect(v.statusCode).toBe(200);
    // Single use.
    expect((await preq(null, 'POST', '/api/portal/login/verify', { email: 'koffi@client.test', code: good }, ip)).statusCode).toBe(401);
    expect((await preq(p, 'POST', '/api/portal/logout')).statusCode).toBe(204);
    expect((await preq(p, 'GET', '/api/portal/me')).statusCode).toBe(401);
  });

  it('keeps customer and staff sessions apart and requires the CSRF value', async () => {
    const p = await signup('sep@client.test');
    // A customer session opens no staff route, a staff session no portal route.
    expect((await t.app.inject({ method: 'GET', url: '/api/customers', cookies: { nvc_session: p.cookie } })).statusCode).toBe(401);
    expect((await req(t, owner, 'GET', '/api/portal/me')).statusCode).toBe(401);
    const noCsrf = await t.app.inject({ method: 'PATCH', url: '/api/portal/profile', payload: { name: 'Hack' }, cookies: { nvc_session: p.cookie } });
    expect(noCsrf.json().code).toBe('csrf_failed');
    const ok = await preq(p, 'PATCH', '/api/portal/profile', { name: 'Séraphin Ouattara', phone: '+225 07 00 00 00' });
    expect(ok.json().customer).toMatchObject({ name: 'Séraphin Ouattara', phone: '+225 07 00 00 00' });
    expect((await preq(p, 'PATCH', '/api/portal/profile', { email: 'autre@client.test' })).statusCode).toBe(422);
  });

  it('refuses a closed account', async () => {
    const p = await signup('closed@client.test');
    await t.ctx.db.query(`UPDATE customers SET status='closed' WHERE lower(email)='closed@client.test'`);
    expect((await preq(p, 'GET', '/api/portal/me')).statusCode).toBe(401);
    await t.ctx.db.query(`DELETE FROM auth_throttle WHERE kind='pcode_addr'`);
    const ip = nextIp();
    const before = t.mailer.sent.length;
    expect((await preq(null, 'POST', '/api/portal/login/start', { email: 'closed@client.test' }, ip)).statusCode).toBe(204);
    expect(t.mailer.sent.length).toBe(before);
  });
});

describe('customer servers', () => {
  it('adds an installation, connects it by heartbeat and bills the servers', async () => {
    const p = await signup('srv@client.test');
    const r = await preq(p, 'POST', '/api/portal/panels', { label: 'Production Abidjan' });
    expect(r.statusCode).toBe(201);
    const { panel, token, install_command } = r.json();
    expect(panel).toMatchObject({ label: 'Production Abidjan', url: null, status: 'provisioning', servers_count: 0 });
    expect(install_command).toBe(`curl -fsSL https://test/install.sh | sudo NAVIRACK_CLOUD_URL=https://console.test NAVIRACK_CLOUD_TOKEN=${token} bash`);
    // Not yet connected: it can be deleted.
    const extra = (await preq(p, 'POST', '/api/portal/panels', { label: 'Essai' })).json();
    expect((await preq(p, 'DELETE', `/api/portal/panels/${extra.panel.id}`)).statusCode).toBe(204);

    const hb = await heartbeat(t, token, {
      panel_version: '1.4.0', panel_url: 'https://panel.kone.ci/',
      servers: [1, 2, 3, 4, 5].map((i) => ({ id: `srv${i}`, name: `web-${i}`, ip: `196.0.0.${i}`, status: 'online', sites_count: i, cpu_pct: 10 })),
    });
    expect(hb.statusCode).toBe(200);
    const s = (await preq(p, 'GET', '/api/portal/servers')).json();
    expect(s.panels[0]).toMatchObject({ url: 'https://panel.kone.ci', version: '1.4.0', status: 'running', servers_count: 5 });
    expect(s.servers).toHaveLength(5);
    expect(s.servers[0]).not.toHaveProperty('customer');
    // 5 servers on cloud-standard: 10 $ + 2 × 1.99 $.
    expect((await preq(p, 'GET', '/api/portal/me')).json()).toMatchObject({ servers_count: 5, subscription: { next_amount_cents: 1398 } });
    // A connected installation is not deleted from the portal.
    expect((await preq(p, 'DELETE', `/api/portal/panels/${panel.id}`)).json().code).toBe('panel_connected');
    // Token rotation: the old token stops working.
    const rot = (await preq(p, 'POST', `/api/portal/panels/${panel.id}/token`)).json();
    expect(rot.token).not.toBe(token);
    expect((await heartbeat(t, token, { panel_version: '1.4.0', servers: [] })).statusCode).toBe(401);
    expect((await heartbeat(t, rot.token, { panel_version: '1.4.0', servers: s.servers.map((x: any) => ({ id: `srv${x.id}`, name: x.name, status: 'online' })) })).statusCode).toBe(200);
    // The staff console sees the customer's servers.
    const me = (await preq(p, 'GET', '/api/portal/me')).json();
    expect((await req(t, owner, 'GET', `/api/servers?customer_id=${me.customer.id}`)).json().total).toBeGreaterThan(0);
  });

  it('does not show or change another customer\'s installations', async () => {
    const a = await signup('a@client.test');
    const b = await signup('b@client.test');
    const pa = (await preq(a, 'POST', '/api/portal/panels', { label: 'A' })).json().panel;
    expect((await preq(b, 'GET', '/api/portal/servers')).json().panels).toEqual([]);
    expect((await preq(b, 'POST', `/api/portal/panels/${pa.id}/token`)).statusCode).toBe(404);
    expect((await preq(b, 'DELETE', `/api/portal/panels/${pa.id}`)).statusCode).toBe(404);
  });

  it('filters the fleet, summarises it and shows one server with its history and billing share', async () => {
    const p = await signup('parc@client.test');
    const { token } = (await preq(p, 'POST', '/api/portal/panels', { label: 'Parc' })).json();
    const fleet = (cpu: number) => ({
      panel_version: '1.4.0',
      servers: [
        { id: 'a', name: 'web-abidjan', ip: '196.1.0.1', status: 'online', sites_count: 12, cpu_pct: cpu, mem_pct: 50, disk_pct: 40 },
        { id: 'b', name: 'web-dakar', ip: '196.1.0.2', status: 'online', sites_count: 3, cpu_pct: 20, mem_pct: 30, disk_pct: 95 },
        { id: 'c', name: 'db-abidjan', ip: '196.1.0.3', status: 'offline', sites_count: 0 },
        { id: 'd', name: 'mail-1', status: 'online', sites_count: 1, cpu_pct: 5 },
      ],
    });
    await heartbeat(t, token, fleet(30));
    t.clock.advance(6 * 60_000);
    await heartbeat(t, token, fleet(70));
    t.clock.advance(60_000);
    await heartbeat(t, token, fleet(80)); // less than 5 minutes after the previous sample: not kept
    const all = (await preq(p, 'GET', '/api/portal/servers')).json();
    expect(all.summary).toMatchObject({ total: 4, online: 3, offline: 1, sites: 16, hot: 1 });
    expect(all.servers.map((s: any) => s.name)).toEqual(['db-abidjan', 'mail-1', 'web-abidjan', 'web-dakar']);
    expect((await preq(p, 'GET', '/api/portal/servers?q=abidjan')).json().servers).toHaveLength(2);
    expect((await preq(p, 'GET', '/api/portal/servers?status=offline')).json().servers.map((s: any) => s.name)).toEqual(['db-abidjan']);
    expect((await preq(p, 'GET', '/api/portal/servers?sort=disk_pct&order=desc')).json().servers[0].name).toBe('web-dakar');
    expect((await preq(p, 'GET', '/api/portal/servers?sort=password')).statusCode).toBe(422);

    const id = all.servers.find((s: any) => s.name === 'web-abidjan').id;
    const d = (await preq(p, 'GET', `/api/portal/servers/${id}`)).json();
    expect(d).toMatchObject({ name: 'web-abidjan', ip: '196.1.0.1', sites_count: 12, cpu_pct: 80, panel: { label: 'Parc' }, billing: { included: true, monthly_cents: 0, currency: 'USD' } });
    expect(d.history.map((h: any) => h.cpu_pct)).toEqual([30, 70]);
    // The 4th server is beyond the 3 included in Cloud Standard.
    const fourth = (await preq(p, 'GET', `/api/portal/servers/${all.servers.find((s: any) => s.name === 'mail-1').id}`)).json();
    expect(fourth.billing).toMatchObject({ included: false, monthly_cents: 199 });
    const other = await signup('autre-parc@client.test');
    expect((await preq(other, 'GET', `/api/portal/servers/${id}`)).statusCode).toBe(404);
  });

  it('refuses changes while suspended', async () => {
    const p = await signup('susp@client.test');
    await t.ctx.db.query(`UPDATE customers SET status='suspended' WHERE lower(email)='susp@client.test'`);
    expect((await preq(p, 'POST', '/api/portal/panels', { label: 'X' })).json().code).toBe('account_suspended');
  });
});

describe('customer invoices', () => {
  it('lists own invoices after the trial, serves the PDF and opens a payment link', async () => {
    const p = await signup('fact@client.test');
    const { token } = (await preq(p, 'POST', '/api/portal/panels', { label: 'Prod' })).json();
    await heartbeat(t, token, { panel_version: '1.4.0', servers: [{ id: '1', name: 'web-1', status: 'online' }] });
    // End of the 14-day trial: the billing engine issues the first invoice.
    t.clock.advance(15 * 86_400_000);
    await runBilling(t.ctx);
    const list = (await preq(p, 'GET', '/api/portal/invoices')).json();
    expect(list.length).toBeGreaterThanOrEqual(1);
    const inv = list[0];
    expect(inv).not.toHaveProperty('customer');
    expect(inv.pdf_url).toBe(`/api/portal/invoices/${inv.id}/pdf`);
    const pdf = await preq(p, 'GET', inv.pdf_url);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    // Another customer cannot read it.
    const other = await signup('other-fact@client.test');
    expect((await preq(other, 'GET', inv.pdf_url)).statusCode).toBe(404);
    const me = (await preq(p, 'GET', '/api/portal/me')).json();
    expect(me.customer.status).toBe('active');
    if (inv.status === 'open') {
      expect((await preq(p, 'GET', `/api/portal/invoices/${inv.id}/providers`)).json().providers).toContain('fake');
      const pay = await preq(p, 'POST', `/api/portal/invoices/${inv.id}/pay`, { provider: 'fake' });
      expect(pay.json().url).toContain('/app/factures?paid=');
      expect((await preq(p, 'POST', `/api/portal/invoices/${inv.id}/pay`, { provider: 'polar' })).json().code).toBe('provider_disabled');
    }
  });

  it('lists the public plans', async () => {
    const r = (await preq(null, 'GET', '/api/portal/plans')).json();
    expect(r.trial_days).toBe(14);
    expect(r.plans.map((x: any) => x.code)).toContain('cloud-standard');
  });
});
