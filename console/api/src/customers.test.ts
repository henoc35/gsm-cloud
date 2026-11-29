import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { as, heartbeat, makeApp, makeCustomer, nextIp, req, type Sess, type TestApp } from './test/helpers.js';

let t: TestApp;
let owner: Sess, support: Sess, finance: Sess;
beforeAll(async () => {
  t = await makeApp();
  owner = await as(t, 'owner'); support = await as(t, 'support'); finance = await as(t, 'finance');
});
afterAll(async () => { await t.app.close(); });

describe('customers', () => {
  it('lists with filters and pagination, shows the detail', async () => {
    const a = await makeCustomer(t, { servers: 4, subscription: true, email: 'kouadio@client.test' });
    await makeCustomer(t, { status: 'trialing' });
    const list = (await req(t, owner, 'GET', '/api/customers?q=kouadio&per_page=10')).json();
    expect(list).toMatchObject({ total: 1, page: 1, per_page: 10 });
    expect(list.items[0]).toMatchObject({ email: 'kouadio@client.test', status: 'active', plan: { code: 'cloud-standard' }, servers_count: 4, mrr_cents: 1000, currency: 'USD', tags: [], notes_count: 0 });
    expect((await req(t, owner, 'GET', '/api/customers?status=trialing')).json().items.every((c: any) => c.status === 'trialing')).toBe(true);
    expect((await req(t, owner, 'GET', '/api/customers?country=CI&plan=cloud-standard')).json().total).toBeGreaterThanOrEqual(1);
    expect((await req(t, owner, 'GET', '/api/customers?sort=mrr_cents')).json().code).toBe('currency_required');
    expect((await req(t, owner, 'GET', '/api/customers?sort=mrr_cents&currency=USD')).statusCode).toBe(200);
    const d = (await req(t, owner, 'GET', `/api/customers/${a.customer.id}`)).json();
    expect(d.subscription).toMatchObject({ status: 'active', plan: { code: 'cloud-standard', base_cents: 1000 }, customer: { id: a.customer.id } });
    expect(d.servers).toHaveLength(4);
    expect(d).toHaveProperty('invoices');
    expect(d).toHaveProperty('payments');
    expect(d).toHaveProperty('events');
    expect(d.credit_balance_cents).toBe(0);
  });

  it('patches with strict validation and audits', async () => {
    const { customer } = await makeCustomer(t);
    const r = await req(t, owner, 'PATCH', `/api/customers/${customer.id}`, { company: 'Garage Bamba', country: 'sn', tags: ['vip', 'vip'] });
    expect(r.json()).toMatchObject({ company: 'Garage Bamba', country: 'SN', tags: ['vip'] });
    expect((await req(t, owner, 'PATCH', `/api/customers/${customer.id}`, { email: 'x@y.z' })).statusCode).toBe(422);
    expect((await req(t, owner, 'PATCH', `/api/customers/${customer.id}`, { country: 'France' })).json().code).toBe('validation_failed');
    const audit = (await req(t, owner, 'GET', `/api/audit?target=customer:${customer.id}`)).json();
    expect(audit.items[0]).toMatchObject({ action: 'customer.update', actor: owner.email });
  });

  it('suspends (panel read-only via heartbeat, sites untouched) and unsuspends', async () => {
    const c = await makeCustomer(t, { servers: 1 });
    expect((await req(t, owner, 'POST', `/api/customers/${c.customer.id}/suspend`, { reason: 'Fraude suspectée' })).json().status).toBe('suspended');
    expect((await req(t, owner, 'POST', `/api/customers/${c.customer.id}/suspend`, { reason: 'encore' })).statusCode).toBe(409);
    const hb = await heartbeat(t, c.token, { panel_version: '0.2.1', servers: [{ id: '1', name: 'srv-1', status: 'online', sites_count: 3 }] });
    expect(hb.statusCode).toBe(200);
    expect(hb.json().read_only).toBe(true);
    expect(hb.json().commands).toEqual([expect.objectContaining({ kind: 'read_only', payload: { enabled: true } })]);
    // Commands are delivered once.
    expect((await heartbeat(t, c.token, { panel_version: '0.2.1', servers: [{ id: '1', name: 'srv-1', status: 'online' }] })).json().commands).toEqual([]);
    expect((await req(t, owner, 'POST', `/api/customers/${c.customer.id}/unsuspend`)).json().status).toBe('active');
    const hb2 = (await heartbeat(t, c.token, { panel_version: '0.2.1', servers: [{ id: '1', name: 'srv-1', status: 'online' }] })).json();
    expect(hb2.read_only).toBe(false);
    const events = (await req(t, owner, 'GET', `/api/customers/${c.customer.id}`)).json().events;
    expect(events.map((e: any) => e.type)).toEqual(expect.arrayContaining(['suspended', 'unsuspended']));
  });

  it('closes only with the typed e-mail', async () => {
    const c = await makeCustomer(t, { subscription: true });
    const bad = await req(t, owner, 'POST', `/api/customers/${c.customer.id}/close`, { reason: 'Demande du client', confirm: 'autre@x.test' });
    expect(bad.json().code).toBe('confirmation_mismatch');
    const ok = await req(t, owner, 'POST', `/api/customers/${c.customer.id}/close`, { reason: 'Demande du client', confirm: c.customer.email.toUpperCase() });
    expect(ok.json()).toMatchObject({ status: 'closed' });
    expect(new Date(ok.json().purge_after).getTime() - t.clock.now.getTime()).toBe(30 * 86_400_000);
    expect((await t.ctx.db.query(`SELECT status FROM subscriptions WHERE id=$1`, [c.sub.id])).rows[0].status).toBe('canceled');
  });

  it('notes: add, list, delete (support only their own)', async () => {
    const c = await makeCustomer(t);
    const n = await req(t, support, 'POST', `/api/customers/${c.customer.id}/notes`, { body: 'Appelé le client' });
    expect(n.statusCode).toBe(201);
    expect(n.json()).toMatchObject({ body: 'Appelé le client', author: { id: support.staffId } });
    const n2 = (await req(t, owner, 'POST', `/api/customers/${c.customer.id}/notes`, { body: 'Note du propriétaire' })).json();
    expect((await req(t, support, 'DELETE', `/api/customers/${c.customer.id}/notes/${n2.id}`)).statusCode).toBe(403);
    expect((await req(t, support, 'DELETE', `/api/customers/${c.customer.id}/notes/${n.json().id}`)).statusCode).toBe(204);
    expect((await req(t, owner, 'GET', `/api/customers/${c.customer.id}`)).json().notes_count).toBe(1);
  });

  it('credits the balance', async () => {
    const c = await makeCustomer(t);
    const r = await req(t, finance, 'POST', `/api/customers/${c.customer.id}/credit`, { amount_cents: 500, currency: 'USD', reason: 'Geste commercial' });
    expect(r.statusCode).toBe(201);
    expect(r.json().balance_cents).toBe(500);
    expect((await req(t, finance, 'POST', `/api/customers/${c.customer.id}/credit`, { amount_cents: -5, currency: 'USD', reason: 'x' })).statusCode).toBe(422);
  });
});

describe('impersonation', () => {
  it('issues a one-time 60 s link, redeemed once by the right panel', async () => {
    const c = await makeCustomer(t);
    const other = await makeCustomer(t);
    expect((await req(t, support, 'POST', `/api/customers/${c.customer.id}/impersonate`, {})).statusCode).toBe(422); // reason required
    const r = await req(t, support, 'POST', `/api/customers/${c.customer.id}/impersonate`, { reason: 'Ticket #42 : erreur 500' });
    expect(r.statusCode).toBe(200);
    const { url, expires_at } = r.json();
    expect(url.startsWith(`${c.panel.url}/console-sso?token=`)).toBe(true);
    expect(new Date(expires_at).getTime() - t.clock.now.getTime()).toBe(60_000);
    const token = decodeURIComponent(new URL(url).searchParams.get('token')!);
    const redeem = (tok: string, panelToken: string) => t.app.inject({ method: 'POST', url: '/api/ingest/impersonation/redeem', headers: { authorization: `Bearer ${panelToken}` }, payload: { token: tok }, remoteAddress: nextIp() });
    expect((await redeem(token, other.token)).statusCode).toBe(401); // another panel
    const ok = await redeem(token, c.token);
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ customer_id: c.customer.id, staff: { email: support.email }, reason: 'Ticket #42 : erreur 500' });
    const again = await redeem(token, c.token);
    expect(again.statusCode).toBe(409);
    expect(again.json().code).toBe('link_used');
    // Tampered token.
    expect((await redeem(token.slice(0, -2) + 'xx', c.token)).statusCode).toBe(401);
    // Shown to the customer, audited.
    const events = (await req(t, owner, 'GET', `/api/customers/${c.customer.id}`)).json().events;
    expect(events.find((e: any) => e.type === 'impersonation' && e.visible_to_customer)).toBeTruthy();
    expect((await req(t, owner, 'GET', '/api/audit?action=customer.impersonate')).json().items[0].details.reason).toBe('Ticket #42 : erreur 500');
  });

  it('expires after 60 s', async () => {
    const c = await makeCustomer(t);
    const { url } = (await req(t, owner, 'POST', `/api/customers/${c.customer.id}/impersonate`, { reason: 'Vérification' })).json();
    t.clock.advance(61_000);
    const r = await t.app.inject({ method: 'POST', url: '/api/ingest/impersonation/redeem', headers: { authorization: `Bearer ${c.token}` }, payload: { token: new URL(url).searchParams.get('token') }, remoteAddress: nextIp() });
    expect(r.statusCode).toBe(409);
    expect(r.json().code).toBe('link_expired');
  });

  it('refuses a bad panel token', async () => {
    const r = await t.app.inject({ method: 'POST', url: '/api/ingest/heartbeat', headers: { authorization: 'Bearer gsmp_1_' + 'x'.repeat(40) }, payload: { panel_version: '1', servers: [] } });
    expect(r.statusCode).toBe(401);
  });
});
