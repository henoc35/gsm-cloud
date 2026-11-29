import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addInterval, periodAmount, prorate } from './services/billing.js';
import { runBilling } from './services/billing.js';
import { as, heartbeat, makeApp, makeCustomer, req, T0, type Sess, type TestApp } from './test/helpers.js';

const DAY = 86_400_000;
const plan = { base_cents: 1000, included_servers: 3, extra_server_cents: 199 };

describe('arithmetic', () => {
  it('period amount = base + max(0, servers - included) × extra', () => {
    expect(periodAmount(plan, 0)).toBe(1000);
    expect(periodAmount(plan, 3)).toBe(1000);
    expect(periodAmount(plan, 4)).toBe(1199);
    expect(periodAmount(plan, 10)).toBe(1000 + 7 * 199);
  });

  it('adds months in UTC with end-of-month clamping', () => {
    expect(addInterval(new Date('2026-01-31T00:00:00Z'), 'month').toISOString()).toBe('2026-02-28T00:00:00.000Z');
    expect(addInterval(new Date('2028-01-31T00:00:00Z'), 'month').toISOString()).toBe('2028-02-29T00:00:00.000Z');
    // The anchor day comes back after a short month.
    expect(addInterval(new Date('2026-02-28T00:00:00Z'), 'month', 31).toISOString()).toBe('2026-03-31T00:00:00.000Z');
    expect(addInterval(new Date('2026-12-15T08:00:00Z'), 'month').toISOString()).toBe('2027-01-15T08:00:00.000Z');
    expect(addInterval(new Date('2026-03-10T00:00:00Z'), 'year').toISOString()).toBe('2027-03-10T00:00:00.000Z');
  });

  it('prorates in cents, rounded half away from zero', () => {
    const s = new Date('2026-11-01T00:00:00Z'), e = new Date('2026-12-01T00:00:00Z');
    expect(prorate(1000, 3000, s, e, new Date('2026-11-16T00:00:00Z'))).toMatchObject({ credit_cents: 500, charge_cents: 1500, net_cents: 1000 });
    // 10 of 30 days left: 1398 × 1/3 = 466; 1000 × 1/3 = 333.33 → 333.
    expect(prorate(1000, 1398, s, e, new Date('2026-11-21T00:00:00Z'))).toMatchObject({ credit_cents: 333, charge_cents: 466, net_cents: 133 });
    // 1 cent × half → 0.5 → 1
    expect(prorate(1, 1, s, e, new Date('2026-11-16T00:00:00Z'))).toMatchObject({ credit_cents: 1, charge_cents: 1 });
    expect(prorate(1000, 3000, s, e, new Date('2026-12-05T00:00:00Z'))).toMatchObject({ credit_cents: 0, charge_cents: 0, net_cents: 0 });
    expect(prorate(1000, 3000, s, e, new Date('2026-10-01T00:00:00Z'))).toMatchObject({ credit_cents: 1000, charge_cents: 3000 });
  });
});

let t: TestApp;
let owner: Sess, finance: Sess;
beforeAll(async () => {
  t = await makeApp();
  owner = await as(t, 'owner'); finance = await as(t, 'finance');
  t.clock.set(T0);
});
afterAll(async () => { await t.app.close(); });

describe('renewal and collection', () => {
  it('renews at period end with the active server count, applies credits, collects', async () => {
    const c = await makeCustomer(t, { servers: 5, subscription: true, periodStart: new Date(T0.getTime() - 30 * DAY), periodEnd: new Date(T0.getTime() - 1000) });
    // A provisioning server and a removed one are not billed.
    await t.ctx.db.query(`INSERT INTO servers (customer_id, panel_id, external_id, name, status) VALUES ($1,$2,'p','new','provisioning')`, [c.customer.id, c.panel.id]);
    await t.ctx.db.query(`INSERT INTO servers (customer_id, panel_id, external_id, name, status, removed_at) VALUES ($1,$2,'r','old','online',$3)`, [c.customer.id, c.panel.id, T0]);
    await req(t, finance, 'POST', `/api/customers/${c.customer.id}/credit`, { amount_cents: 300, currency: 'USD', reason: 'Geste commercial' });
    const r = await runBilling(t.ctx, T0);
    expect(r).toMatchObject({ renewed: 1, attempts: 1 });
    const inv = (await req(t, owner, 'GET', `/api/invoices?customer_id=${c.customer.id}`)).json().items[0];
    expect(inv.number).toMatch(/^GSMC-2026-\d{5}$/);
    expect(inv.lines).toEqual([
      expect.objectContaining({ quantity: 1, unit_cents: 1000, total_cents: 1000 }),
      expect.objectContaining({ label: 'Serveurs supplémentaires (5 serveurs actifs)', quantity: 2, unit_cents: 199, total_cents: 398 }),
      expect.objectContaining({ label: 'Crédit appliqué', total_cents: -300 }),
    ]);
    expect(inv.total_cents).toBe(1098);
    expect(inv.status).toBe('paid');
    const sub = (await req(t, owner, 'GET', `/api/subscriptions?customer_id=${c.customer.id}`)).json().items[0];
    expect(sub).toMatchObject({ servers_billed: 5, amount_cents: 1398, customer: { id: c.customer.id } });
    expect(new Date(sub.current_period_start).getTime()).toBe(T0.getTime() - 1000);
    // Idempotent: a second run does nothing.
    expect(await runBilling(t.ctx, T0)).toMatchObject({ renewed: 0, attempts: 0 });
    const pays = (await req(t, owner, 'GET', `/api/payments?customer_id=${c.customer.id}`)).json().items;
    expect(pays).toHaveLength(1);
    expect(pays[0]).toMatchObject({ status: 'succeeded', amount_cents: 1098, provider: 'fake', method: 'card' });
    expect((await req(t, owner, 'GET', `/api/customers/${c.customer.id}`)).json().credit_balance_cents).toBe(0);
  });

  it('retries failed payments on the dunning days, then suspends; payment lifts the suspension', async () => {
    const c = await makeCustomer(t, { email: 'bad+fail@client.test', servers: 1, subscription: true, periodStart: new Date(T0.getTime() - 30 * DAY), periodEnd: new Date(T0.getTime() - 1000) });
    await heartbeat(t, c.token, { panel_version: '0.2.1', servers: [{ id: '1', name: 'srv-1', status: 'online' }] });
    await runBilling(t.ctx, T0);
    const inv = () => t.ctx.db.query(`SELECT * FROM invoices WHERE customer_id=$1`, [c.customer.id]).then((r) => r.rows[0]);
    let i = await inv();
    expect(i.status).toBe('open');
    expect(i.attempts).toBe(1);
    expect(new Date(i.next_attempt_at).getTime()).toBe(T0.getTime() + DAY);
    expect((await req(t, owner, 'GET', `/api/customers/${c.customer.id}`)).json().status).toBe('past_due');
    const alerts = (await req(t, owner, 'GET', '/api/alerts?status=open&kind=payment_failed')).json();
    expect(alerts.find((a: any) => a.target === `invoice:${i.id}`)).toMatchObject({ level: 'warning' });
    for (const [day, attempts, next] of [[1, 2, 3], [3, 3, 7], [7, 4, null]] as const) {
      await runBilling(t.ctx, new Date(T0.getTime() + day * DAY));
      i = await inv();
      expect(i.attempts).toBe(attempts);
      expect(i.next_attempt_at ? new Date(i.next_attempt_at).getTime() : null).toBe(next === null ? null : T0.getTime() + next * DAY);
    }
    expect(Number((await t.ctx.db.query(`SELECT count(*)::int AS n FROM payments WHERE customer_id=$1 AND status='failed'`, [c.customer.id])).rows[0].n)).toBe(4);
    // Day 13: not yet.
    expect((await runBilling(t.ctx, new Date(T0.getTime() + 13 * DAY))).suspended).toBe(0);
    expect((await runBilling(t.ctx, new Date(T0.getTime() + 14 * DAY))).suspended).toBe(1);
    const cust = (await req(t, owner, 'GET', `/api/customers/${c.customer.id}`)).json();
    expect(cust.status).toBe('suspended');
    expect(cust.panels[0].read_only).toBe(true);
    // Sites keep running: the panel is only told to go read-only.
    const hb = (await heartbeat(t, c.token, { panel_version: '0.2.1', servers: [{ id: '1', name: 'srv-1', status: 'online' }] })).json();
    expect(hb.read_only).toBe(true);
    expect(hb.commands.map((x: any) => x.kind)).toEqual(['read_only']);
    // Paid by bank transfer → back to active, panel writable.
    const paid = await req(t, finance, 'POST', `/api/invoices/${i.id}/mark-paid`, { method: 'bank', reference: 'VIR-2026-118' });
    expect(paid.json().status).toBe('paid');
    const after = (await req(t, owner, 'GET', `/api/customers/${c.customer.id}`)).json();
    expect(after.status).toBe('active');
    expect(after.panels[0].read_only).toBe(false);
    expect((await req(t, owner, 'GET', '/api/alerts?status=open&kind=payment_failed')).json().find((a: any) => a.target === `invoice:${i.id}`)).toBeUndefined();
    expect((await req(t, finance, 'POST', `/api/invoices/${i.id}/mark-paid`, { method: 'bank', reference: 'x' })).statusCode).toBe(409);
  });

  it('turns a trial into a paid subscription at its end', async () => {
    const c = await makeCustomer(t, { status: 'trialing', subscription: true, periodStart: new Date(T0.getTime() - 14 * DAY), periodEnd: new Date(T0.getTime() - 1) });
    await runBilling(t.ctx, T0);
    expect((await t.ctx.db.query(`SELECT status FROM customers WHERE id=$1`, [c.customer.id])).rows[0].status).toBe('active');
    expect((await t.ctx.db.query(`SELECT status FROM subscriptions WHERE id=$1`, [c.sub.id])).rows[0].status).toBe('active');
  });

  it('ends a subscription canceled at period end; resume before the end', async () => {
    const c = await makeCustomer(t, { subscription: true, periodStart: new Date(T0.getTime() - 20 * DAY), periodEnd: new Date(T0.getTime() + 10 * DAY) });
    expect((await req(t, owner, 'POST', `/api/subscriptions/${c.sub.id}/cancel`, { at_period_end: true, reason: 'Trop cher' })).json().cancel_at_period_end).toBe(true);
    expect((await req(t, owner, 'POST', `/api/subscriptions/${c.sub.id}/resume`)).json().cancel_at_period_end).toBe(false);
    await req(t, owner, 'POST', `/api/subscriptions/${c.sub.id}/cancel`, { at_period_end: true, reason: 'Trop cher' });
    expect((await runBilling(t.ctx, new Date(T0.getTime() + 11 * DAY))).canceled).toBe(1);
    expect((await t.ctx.db.query(`SELECT status FROM subscriptions WHERE id=$1`, [c.sub.id])).rows[0].status).toBe('canceled');
    expect((await t.ctx.db.query(`SELECT count(*)::int AS n FROM invoices WHERE subscription_id=$1`, [c.sub.id])).rows[0].n).toBe(0);
  });
});

describe('plan change with proration', () => {
  it('previews then invoices the difference; a downgrade becomes credit', async () => {
    const pro = (await req(t, owner, 'POST', '/api/plans', { code: 'cloud-pro', name: 'Cloud Pro', base_cents: 3000, included_servers: 3, extra_server_cents: 199 })).json();
    expect(pro.id).toBeTruthy();
    const c = await makeCustomer(t, { subscription: true, periodStart: new Date(T0.getTime() - 15 * DAY), periodEnd: new Date(T0.getTime() + 15 * DAY) });
    const preview = await req(t, finance, 'POST', `/api/subscriptions/${c.sub.id}/change-plan`, { plan_id: pro.id, prorate: true, preview: true });
    expect(preview.json().proration).toMatchObject({ preview: true, credit_cents: 500, charge_cents: 1500, net_cents: 1000, invoice_id: null, new_amount_cents: 3000 });
    expect((await t.ctx.db.query(`SELECT plan_id FROM subscriptions WHERE id=$1`, [c.sub.id])).rows[0].plan_id).not.toBe(pro.id);
    const r = (await req(t, finance, 'POST', `/api/subscriptions/${c.sub.id}/change-plan`, { plan_id: pro.id, prorate: true })).json();
    expect(r.proration).toMatchObject({ preview: false, credit_cents: 500, charge_cents: 1500, net_cents: 1000 });
    expect(r.subscription).toMatchObject({ plan: { code: 'cloud-pro' }, amount_cents: 3000 });
    const inv = (await req(t, owner, 'GET', `/api/invoices/${r.proration.invoice_id}`)).json();
    expect(inv.total_cents).toBe(1000);
    expect(inv.lines.map((l: any) => l.total_cents)).toEqual([1500, -500]);
    // Back down five days later: 10 of 30 days left → credit 1000, charge 333 → 667 credited.
    t.clock.set(new Date(T0.getTime() + 5 * DAY));
    const std = (await req(t, owner, 'GET', '/api/plans')).json().find((p: any) => p.code === 'cloud-standard');
    const down = (await req(t, finance, 'POST', `/api/subscriptions/${c.sub.id}/change-plan`, { plan_id: std.id, prorate: true })).json();
    expect(down.proration).toMatchObject({ credit_cents: 1000, charge_cents: 333, net_cents: -667, invoice_id: null });
    expect((await req(t, owner, 'GET', `/api/customers/${c.customer.id}`)).json().credit_balance_cents).toBe(667);
    t.clock.set(T0);
  });
});

describe('invoices and payments', () => {
  it('voids (credits come back), refunds partially then fully, renders the PDF', async () => {
    const c = await makeCustomer(t, { email: 'void+fail@client.test', subscription: true, periodStart: new Date(T0.getTime() - 30 * DAY), periodEnd: new Date(T0.getTime() - 1) });
    await req(t, finance, 'POST', `/api/customers/${c.customer.id}/credit`, { amount_cents: 200, currency: 'USD', reason: 'Avoir' });
    await runBilling(t.ctx, T0);
    const inv = (await req(t, owner, 'GET', `/api/invoices?customer_id=${c.customer.id}`)).json().items[0];
    expect(inv).toMatchObject({ status: 'open', total_cents: 800 });
    expect((await req(t, finance, 'POST', `/api/invoices/${inv.id}/void`, { reason: 'Erreur de facturation' })).json().status).toBe('void');
    expect((await req(t, owner, 'GET', `/api/customers/${c.customer.id}`)).json().credit_balance_cents).toBe(200);
    expect((await req(t, finance, 'POST', `/api/invoices/${inv.id}/void`, {})).statusCode).toBe(409);

    const c2 = await makeCustomer(t, { subscription: true, periodStart: new Date(T0.getTime() - 30 * DAY), periodEnd: new Date(T0.getTime() - 1) });
    await runBilling(t.ctx, T0);
    const pay = (await req(t, owner, 'GET', `/api/payments?customer_id=${c2.customer.id}&provider=fake&method=card`)).json().items[0];
    expect(pay.status).toBe('succeeded');
    expect((await req(t, finance, 'POST', `/api/payments/${pay.id}/refund`, { amount_cents: 2000, reason: 'Trop' })).json().code).toBe('amount_too_high');
    const p1 = (await req(t, finance, 'POST', `/api/payments/${pay.id}/refund`, { amount_cents: 400, reason: 'Geste commercial' })).json();
    expect(p1.payment).toMatchObject({ status: 'succeeded', refunded_cents: 400 });
    const p2 = (await req(t, finance, 'POST', `/api/payments/${pay.id}/refund`, { amount_cents: 600, reason: 'Résiliation' })).json();
    expect(p2.payment).toMatchObject({ status: 'refunded', refunded_cents: 1000 });
    expect(t.fake.refunds.map((r) => r.amount_cents)).toEqual([400, 600]);
    expect((await req(t, finance, 'POST', `/api/payments/${pay.id}/refund`, { amount_cents: 1, reason: 'encore' })).statusCode).toBe(409);

    const pdf = await req(t, owner, 'GET', `/api/invoices/${pay.invoice_id}/pdf`);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.rawPayload.subarray(0, 8).toString('latin1')).toBe('%PDF-1.4');
    const body = pdf.rawPayload.toString('latin1');
    expect(body).toMatch(/FACTURE GSMC-2026-\d{5}/);
    expect(body).toMatch(/%%EOF\n$/);
    // xref offsets point at the objects.
    const xref = Number(/startxref\n(\d+)/.exec(body)![1]);
    expect(body.slice(xref, xref + 4)).toBe('xref');
    const first = Number(/xref\n0 \d+\n0000000000 65535 f \n(\d{10})/.exec(body)![1]);
    expect(body.slice(first, first + 7)).toBe('1 0 obj');
  });

  it('creates a checkout link with an enabled provider only', async () => {
    const c = await makeCustomer(t, { email: 'chk+fail@client.test', subscription: true, periodStart: new Date(T0.getTime() - 30 * DAY), periodEnd: new Date(T0.getTime() - 1) });
    await runBilling(t.ctx, T0);
    const inv = (await req(t, owner, 'GET', `/api/invoices?customer_id=${c.customer.id}&status=open`)).json().items[0];
    expect((await req(t, finance, 'POST', `/api/invoices/${inv.id}/checkout`, { provider: 'paystack' })).json().code).toBe('provider_disabled');
    const r = await req(t, finance, 'POST', `/api/invoices/${inv.id}/checkout`, { provider: 'fake' });
    expect(r.json().url).toMatch(/^https:\/\/console\.test\/paiement\/merci/);
  });
});
