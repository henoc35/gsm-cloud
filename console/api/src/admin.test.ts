import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate, openDb, SCHEMA_VERSION } from './db/index.js';
import { runAlerts } from './services/alerts.js';
import { seedDemo, seedOwner } from './seed.js';
import { as, createStaff, heartbeat, makeApp, makeCustomer, req, T0, type Sess, type TestApp } from './test/helpers.js';

let t: TestApp;
let owner: Sess, admin: Sess;
beforeAll(async () => {
  t = await makeApp();
  owner = await as(t, 'owner'); admin = await as(t, 'admin');
});
afterAll(async () => { await t.app.close(); });

describe('health and migrations', () => {
  it('answers health without auth', async () => {
    expect((await t.app.inject({ method: 'GET', url: '/api/health' })).json()).toMatchObject({ ok: true, db: true, schema: SCHEMA_VERSION });
  });
  it('migrates idempotently and seeds cloud-standard', async () => {
    const db = await openDb('pglite:memory');
    expect(await migrate(db)).toEqual({ from: null, to: SCHEMA_VERSION });
    expect(await migrate(db)).toEqual({ from: SCHEMA_VERSION, to: SCHEMA_VERSION });
    expect((await db.query(`SELECT code, base_cents, included_servers, extra_server_cents, currency, interval FROM plans`)).rows).toEqual([
      { code: 'cloud-standard', base_cents: 1000, included_servers: 3, extra_server_cents: 199, currency: 'USD', interval: 'month' },
    ]);
    await db.close();
  });

  it('renames the old "hebergeurs" edition to "hosting" (schema 1 to 2)', async () => {
    const db = await openDb('pglite:memory');
    await migrate(db);
    // As written by schema 1.
    await db.query(`ALTER TABLE plans DROP CONSTRAINT plans_edition_check`);
    await db.query(`ALTER TABLE plans ADD CONSTRAINT plans_edition_check CHECK (edition IN ('cloud','hebergeurs'))`);
    await db.query(`INSERT INTO plans (code, name, base_cents, included_servers, extra_server_cents, edition) VALUES ('hp', 'HP', 9900, 5, 900, 'hebergeurs')`);
    await db.query(`INSERT INTO licences (licence_id, licensee, edition, max_servers, months, request_json, expires_at) VALUES ('L-1', 'X', 'hebergeurs', 1, 1, '{"edition":"hebergeurs"}', now())`);
    await db.query(`UPDATE console_meta SET value='1' WHERE key='schema_version'`);
    expect(await migrate(db)).toEqual({ from: 1, to: SCHEMA_VERSION });
    expect((await db.query(`SELECT edition FROM plans WHERE code='hp'`)).rows[0].edition).toBe('hosting');
    expect((await db.query(`SELECT edition, request_json FROM licences`)).rows[0]).toEqual({ edition: 'hosting', request_json: '{"edition":"hosting"}' });
    await expect(db.query(`INSERT INTO plans (code, name, base_cents, included_servers, extra_server_cents, edition) VALUES ('x', 'X', 1, 1, 1, 'hebergeurs')`)).rejects.toThrow();
    await db.close();
  });
});

describe('servers, panels and heartbeats', () => {
  it('ingests heartbeats, detects offline servers, stages upgrades', async () => {
    const c = await makeCustomer(t);
    const hb = await heartbeat(t, c.token, { panel_version: '0.2.0', customer: { mfa_enabled: true }, servers: [
      { id: 'a', name: 'principal', ip: '203.0.113.5', region: 'af-west', status: 'online', agent_version: '0.2.0', sites_count: 12, cpu_pct: 31.5, mem_pct: 60, disk_pct: 45 },
      { id: 'b', name: 'secours', status: 'online' },
    ] });
    expect(hb.statusCode).toBe(200);
    const list = (await req(t, owner, 'GET', `/api/servers?customer_id=${c.customer.id}&region=af-west`)).json();
    expect(list.total).toBe(2);
    const srv = list.items.find((s: any) => s.name === 'principal');
    expect(srv).toMatchObject({ ip: '203.0.113.5', status: 'online', sites_count: 12, panel_version: '0.2.0', customer: { id: c.customer.id } });
    expect((await req(t, owner, 'GET', `/api/servers/${srv.id}`)).json().cpu_pct).toBeCloseTo(31.5);
    expect((await req(t, owner, 'GET', `/api/customers/${c.customer.id}`)).json().mfa_enabled).toBe(true);
    // "b" is no longer reported: removed (not billed).
    await heartbeat(t, c.token, { panel_version: '0.2.0', servers: [{ id: 'a', name: 'principal', status: 'online' }] });
    expect((await req(t, owner, 'GET', `/api/servers?customer_id=${c.customer.id}`)).json().total).toBe(1);
    // 11 minutes without news: offline + alert; back online resolves it.
    await runAlerts(t.ctx.db, new Date(t.clock.now.getTime() + 11 * 60_000));
    expect((await req(t, owner, 'GET', `/api/servers/${srv.id}`)).json().status).toBe('offline');
    const alert = (await req(t, owner, 'GET', '/api/alerts?status=open&kind=server_offline')).json().find((a: any) => a.target === `server:${srv.id}`);
    expect(alert).toMatchObject({ level: 'warning' });
    await heartbeat(t, c.token, { panel_version: '0.2.0', servers: [{ id: 'a', name: 'principal', status: 'online' }] });
    expect((await req(t, owner, 'GET', '/api/alerts?status=resolved&kind=server_offline')).json().find((a: any) => a.id === alert.id)).toBeTruthy();

    const up = await req(t, admin, 'POST', `/api/panels/${c.panel.id}/upgrade`, { version: '0.3.0' });
    expect(up.json()).toMatchObject({ status: 'upgrading', target_version: '0.3.0' });
    expect((await req(t, admin, 'POST', `/api/panels/${c.panel.id}/upgrade`, { version: 'latest' })).statusCode).toBe(422);
    const cmd = (await heartbeat(t, c.token, { panel_version: '0.2.0', servers: [] })).json().commands;
    expect(cmd).toEqual([expect.objectContaining({ kind: 'upgrade', payload: { version: '0.3.0', stages: ['panel', 'agents'] } })]);
    expect((await req(t, owner, 'GET', `/api/panels/${c.panel.id}`)).json().status).toBe('upgrading');
    await heartbeat(t, c.token, { panel_version: '0.3.0', servers: [] });
    expect((await req(t, owner, 'GET', `/api/panels?version=0.3.0`)).json().items[0]).toMatchObject({ id: c.panel.id, status: 'running', target_version: null });
    expect((await req(t, admin, 'POST', `/api/panels/${c.panel.id}/restart`)).json().status).toBe('restarting');
  });

  it('creates a panel with a one-time token and rotates it', async () => {
    const c = await makeCustomer(t);
    const r = await req(t, admin, 'POST', '/api/panels', { customer_id: c.customer.id, url: 'https://nouveau.panel.test/', region: 'eu-west' });
    expect(r.statusCode).toBe(201);
    const { panel, token } = r.json();
    expect(panel).toMatchObject({ url: 'https://nouveau.panel.test', token_set: true });
    expect(token).toMatch(/^gsmp_\d+_/);
    expect((await heartbeat(t, token, { panel_version: '0.2.1', servers: [] })).statusCode).toBe(200);
    const rotated = (await req(t, admin, 'POST', `/api/panels/${panel.id}/token`)).json().token;
    expect((await heartbeat(t, token, { panel_version: '0.2.1', servers: [] })).statusCode).toBe(401);
    expect((await heartbeat(t, rotated, { panel_version: '0.2.1', servers: [] })).statusCode).toBe(200);
    // The hash, never the token, is stored.
    const row = (await t.ctx.db.query(`SELECT token_hash FROM panels WHERE id=$1`, [panel.id])).rows[0];
    expect(row.token_hash.startsWith('$argon2id$')).toBe(true);
  });
});

describe('staff, audit, alerts', () => {
  it('invites, updates, protects the last owner, deletes', async () => {
    const r = await req(t, owner, 'POST', '/api/staff', { email: 'Nouvelle@Staff.test', name: 'Nouvelle', role: 'support' });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ email: 'nouvelle@staff.test', role: 'support', invited: true, mfa: { totp: false, passkeys: 0 } });
    expect(t.mailer.last('nouvelle@staff.test')!.subject).toMatch(/Invitation/);
    expect((await req(t, owner, 'POST', '/api/staff', { email: 'nouvelle@staff.test', name: 'X', role: 'admin' })).statusCode).toBe(409);
    expect((await req(t, owner, 'PATCH', `/api/staff/${r.json().id}`, { role: 'finance' })).json().role).toBe('finance');
    expect((await req(t, owner, 'PATCH', `/api/staff/${owner.staffId}`, { role: 'admin' })).json().code).toBe('self_change');
    expect((await req(t, owner, 'DELETE', `/api/staff/${owner.staffId}`)).json().code).toBe('self_change');
    expect((await req(t, owner, 'DELETE', `/api/staff/${r.json().id}`)).statusCode).toBe(204);
    const list = (await req(t, owner, 'GET', '/api/staff')).json();
    expect(list.find((s: any) => s.id === owner.staffId)).toMatchObject({ role: 'owner', invited: false });
    // Last owner: a second owner can demote the first only while another remains.
    const o2 = await createStaff(t, 'owner');
    expect((await req(t, owner, 'PATCH', `/api/staff/${o2.id}`, { disabled: true })).statusCode).toBe(200);
    const onlyOwner = await t.ctx.db.query(`SELECT count(*)::int AS n FROM staff WHERE role='owner' AND NOT disabled`);
    expect(onlyOwner.rows[0].n).toBe(1);
  });

  it('filters the audit log', async () => {
    const all = (await req(t, owner, 'GET', '/api/audit?per_page=200')).json();
    expect(all.total).toBeGreaterThan(5);
    const staffOnly = (await req(t, owner, 'GET', '/api/audit?action=staff.')).json();
    expect(staffOnly.items.every((i: any) => i.action.startsWith('staff.'))).toBe(true);
    const mine = (await req(t, owner, 'GET', `/api/audit?actor=${owner.staffId}&from=2026-01-01`)).json();
    expect(mine.items.every((i: any) => i.actor_id === owner.staffId)).toBe(true);
    expect((await req(t, owner, 'GET', '/api/audit?to=2000-01-01')).json().total).toBe(0);
  });

  it('resolves an alert once', async () => {
    await t.ctx.db.query(`INSERT INTO alerts (level, kind, message, target) VALUES ('critical','server_offline','test','server:999')`);
    const a = (await req(t, owner, 'GET', '/api/alerts?status=open')).json().find((x: any) => x.target === 'server:999');
    expect((await req(t, admin, 'POST', `/api/alerts/${a.id}/resolve`)).json().resolved_at).toBeTruthy();
    expect((await req(t, admin, 'POST', `/api/alerts/${a.id}/resolve`)).statusCode).toBe(409);
  });
});

describe('dashboard and demo seed', () => {
  it('computes the metrics in SQL over the demo data', async () => {
    const d = await makeApp();
    await seedOwner(d.ctx.db, 'owner@demo.test', 'Owner');
    expect((await seedDemo(d.ctx.db, T0)).created).toBe(true);
    expect((await seedDemo(d.ctx.db, T0)).created).toBe(false);
    const s = await as(d, 'readonly');
    const dash = (await req(d, s, 'GET', '/api/dashboard')).json();
    expect(dash.customers).toMatchObject({ total: 19, active: 12, trialing: 3, past_due: 2, suspended: 2, closed: 1 });
    expect(dash.currency).toBe('USD');
    expect(dash.mrr.map((m: any) => m.currency).sort()).toEqual(['USD', 'XOF']);
    expect(dash.mrr_cents).toBe(dash.mrr.find((m: any) => m.currency === 'USD').cents);
    expect(dash.mrr_cents).toBeGreaterThan(0);
    expect(dash.signups_30d).toHaveLength(30);
    expect(dash.revenue_30d.filter((r: any) => r.currency === 'USD')).toHaveLength(30);
    expect(dash.revenue_30d.some((r: any) => r.currency === 'XOF' && r.cents > 0)).toBe(true);
    expect(dash.servers.total).toBeGreaterThan(20);
    expect(dash.servers.offline).toBeGreaterThanOrEqual(1);
    expect(dash.churn_rate_30d).toBeGreaterThan(0);
    expect(dash.churn_rate_30d).toBeLessThan(1);
    expect(dash.failed_payments_7d).toBeGreaterThanOrEqual(0);
    expect(dash.open_alerts).toBeGreaterThanOrEqual(1);
    const demo = (await req(d, s, 'GET', '/api/customers?per_page=50')).json();
    expect(demo.items.every((c: any) => c.is_demo && c.tags.includes('démo') && c.email.endsWith('@demo.example'))).toBe(true);
    expect(new Set(demo.items.map((c: any) => c.country))).toEqual(new Set(['CI', 'SN', 'FR']));
    expect((await req(d, s, 'GET', '/api/payments?currency=XOF&method=mobile_money')).json().total).toBeGreaterThan(0);
    expect((await req(d, s, 'GET', '/api/licences')).json().total).toBe(1);
    await d.app.close();
  });
});

describe('web app', () => {
  it('serves the built SPA with fallback, never for /api or missing assets', async () => {
    const { mkdtempSync, writeFileSync, mkdirSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { tmpdir } = await import('node:os');
    const dir = mkdtempSync(join(tmpdir(), 'web-'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>Console</title>');
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'assets', 'app.js'), 'console.log(1)');
    const w = await makeApp({ cfg: { webDist: dir } });
    const page = await w.app.inject({ method: 'GET', url: '/clients/12' });
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('<title>Console</title>');
    expect(page.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect((await w.app.inject({ method: 'GET', url: '/assets/app.js' })).headers['cache-control']).toContain('immutable');
    expect((await w.app.inject({ method: 'GET', url: '/assets/missing.js' })).statusCode).toBe(404);
    expect((await w.app.inject({ method: 'GET', url: '/api/nope' })).json().code).toBe('not_found');
    await w.app.close();
  });
});
