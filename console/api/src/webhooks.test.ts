import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cinetpayAmount, cinetpayToken, CinetPayProvider, CINETPAY_FIELDS } from './providers/cinetpay.js';
import { verifyPaddleSignature } from './providers/paddle.js';
import { verifyPaystackSignature } from './providers/paystack.js';
import { verifyStandardWebhook } from './providers/polar.js';
import { runBilling } from './services/billing.js';
import { as, makeApp, makeCustomer, nextIp, req, T0, type Sess, type TestApp } from './test/helpers.js';

describe('signature schemes', () => {
  it('Polar / Standard Webhooks: published test vector', () => {
    // Vector from https://docs.svix.com/receiving/verifying-payloads/how-manual (Standard Webhooks scheme used by
    // Polar for secrets created since 8 September 2026).
    const headers = { 'webhook-id': 'msg_p5jXN8AQM9LWM0D4loKWxJek', 'webhook-timestamp': '1614265330', 'webhook-signature': 'v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=' };
    const body = Buffer.from('{"test": 2432232314}');
    const at = new Date(1614265330 * 1000);
    expect(verifyStandardWebhook('whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw', headers, body, at)).toBe(true);
    // Several signatures, one valid.
    expect(verifyStandardWebhook('whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw', { ...headers, 'webhook-signature': 'v1,AAAA v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=' }, body, at)).toBe(true);
    expect(verifyStandardWebhook('whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw', headers, Buffer.from('{"test": 2432232315}'), at)).toBe(false);
    // Outside the 5-minute window.
    expect(verifyStandardWebhook('whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw', headers, body, new Date(at.getTime() + 301_000))).toBe(false);
    // Legacy Polar key: UTF-8 bytes of the whole secret.
    const legacy = 'whsec_legacy-secret';
    const sig = createHmac('sha256', Buffer.from(legacy)).update(`msg_1.1614265330.${body}`).digest('base64');
    expect(verifyStandardWebhook(legacy, { 'webhook-id': 'msg_1', 'webhook-timestamp': '1614265330', 'webhook-signature': `v1,${sig}` }, body, at)).toBe(true);
  });

  it('Paddle: ts:body HMAC-SHA256, several h1, tolerance', () => {
    const body = Buffer.from('{"event_id":"evt_01","event_type":"transaction.completed"}');
    const ts = 1764400000;
    const h1 = createHmac('sha256', 'pdl_ntfset_secret').update(`${ts}:${body}`).digest('hex');
    const at = new Date(ts * 1000 + 2000);
    expect(verifyPaddleSignature('pdl_ntfset_secret', `ts=${ts};h1=${h1}`, body, at)).toBe(true);
    expect(verifyPaddleSignature('pdl_ntfset_secret', `ts=${ts};h1=deadbeef;h1=${h1}`, body, at)).toBe(true);
    expect(verifyPaddleSignature('other', `ts=${ts};h1=${h1}`, body, at)).toBe(false);
    expect(verifyPaddleSignature('pdl_ntfset_secret', `ts=${ts};h1=${h1}`, body, new Date(ts * 1000 + 120_000))).toBe(false);
  });

  it('Paystack: legacy x-paystack-signature and the newer Paystack-Signature', () => {
    const body = Buffer.from('{"event":"charge.success","data":{"id":1}}');
    const legacy = createHmac('sha512', 'sk_test_x').update(body).digest('hex');
    const now = new Date(1764400000 * 1000);
    expect(verifyPaystackSignature({ secretKey: 'sk_test_x' }, { 'x-paystack-signature': legacy }, body, now)).toBe(true);
    expect(verifyPaystackSignature({ secretKey: 'sk_test_y' }, { 'x-paystack-signature': legacy }, body, now)).toBe(false);
    const v1 = createHmac('sha512', 'whsec_abc').update(`1764400000.${body}`).digest('hex');
    const h = { 'paystack-signature': `t=1764400000,v1=whk_old:${'0'.repeat(128)},v1=whk_new:${v1}` };
    expect(verifyPaystackSignature({ webhookSecret: 'whsec_abc' }, h, body, now)).toBe(true);
    expect(verifyPaystackSignature({ webhookSecret: 'whsec_abc' }, h, body, new Date(now.getTime() + 301_000))).toBe(false);
  });

  it('CinetPay: x-token over the documented fields, status read from /payment/check', async () => {
    const fields: Record<string, string> = Object.fromEntries(CINETPAY_FIELDS.map((k) => [k, '']));
    Object.assign(fields, { cpm_site_id: '105', cpm_trans_id: 'gsmc12xabc', cpm_amount: '6000', cpm_currency: 'XOF', payment_method: 'OM', cpm_custom: '12' });
    const raw = Buffer.from(new URLSearchParams(fields).toString());
    const token = createHmac('sha256', 'cp_secret').update(CINETPAY_FIELDS.map((k) => fields[k]).join('')).digest('hex');
    expect(cinetpayToken('cp_secret', fields)).toBe(token);
    const calls: any[] = [];
    const fakeFetch = (async (url: string, init: any) => {
      calls.push({ url, body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ code: '00', message: 'SUCCES', data: { amount: '6000', currency: 'XOF', status: 'ACCEPTED', payment_method: 'OM', metadata: '12' } }), { status: 200 });
    }) as typeof fetch;
    const cp = new CinetPayProvider({ CINETPAY_API_KEY: 'k', CINETPAY_SITE_ID: '105', CINETPAY_SECRET_KEY: 'cp_secret' }, fakeFetch);
    const input = { headers: { 'x-token': token }, rawBody: raw, now: new Date() };
    expect(cp.verifyWebhook(input)).toBe(true);
    expect(cp.verifyWebhook({ ...input, headers: { 'x-token': token.replace(/^./, token[0] === 'a' ? 'b' : 'a') } })).toBe(false);
    const parsed = await cp.parseWebhook(input);
    expect(calls[0]).toMatchObject({ url: 'https://api-checkout.cinetpay.com/v2/payment/check', body: { site_id: '105', transaction_id: 'gsmc12xabc' } });
    expect(parsed).toMatchObject({ event_id: 'gsmc12xabc:ACCEPTED', events: [{ type: 'payment.succeeded', invoice_id: 12, amount_cents: 600000, currency: 'XOF', method: 'mobile_money' }] });
    expect(cinetpayAmount(600001, 'XOF')).toBe(6005);
    expect(cinetpayAmount(1099, 'USD')).toBe(11);
  });
});

let t: TestApp;
let owner: Sess;
beforeAll(async () => {
  t = await makeApp({ env: { PAYSTACK_SECRET_KEY: 'sk_test_console' } });
  owner = await as(t, 'owner');
});
afterAll(async () => { await t.app.close(); });

const post = (provider: string, body: string, headers: Record<string, string>) =>
  t.app.inject({ method: 'POST', url: `/api/webhooks/${provider}`, payload: body, headers: { 'content-type': 'application/json', ...headers }, remoteAddress: nextIp() });

describe('webhook endpoint', () => {
  async function openInvoice(email: string) {
    const c = await makeCustomer(t, { email, subscription: true, periodStart: new Date(T0.getTime() - 30 * 86_400_000), periodEnd: new Date(T0.getTime() - 1) });
    await runBilling(t.ctx, T0);
    return (await t.ctx.db.query(`SELECT * FROM invoices WHERE customer_id=$1`, [c.customer.id])).rows[0];
  }

  it('fake provider: verified, applied, idempotent by event id', async () => {
    const inv = await openInvoice('wh+fail@client.test');
    expect(inv.status).toBe('open');
    const body = JSON.stringify({ id: 'evt_100', type: 'payment.succeeded', data: { ref: 'pay_100', invoice_id: inv.id, amount_cents: inv.total_cents, currency: 'USD' } });
    expect((await post('fake', body, { 'x-fake-signature': 'bad' })).statusCode).toBe(401);
    const ok = await post('fake', body, { 'x-fake-signature': t.fake.sign(body) });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual({ ok: true, duplicate: false });
    expect((await t.ctx.db.query(`SELECT status FROM invoices WHERE id=$1`, [inv.id])).rows[0].status).toBe('paid');
    const dup = await post('fake', body, { 'x-fake-signature': t.fake.sign(body) });
    expect(dup.json()).toEqual({ ok: true, duplicate: true });
    expect(Number((await t.ctx.db.query(`SELECT count(*)::int AS n FROM payments WHERE provider_ref='pay_100'`)).rows[0].n)).toBe(1);
    // Same payment under another event id: still one payment.
    const body2 = body.replace('evt_100', 'evt_101');
    expect((await post('fake', body2, { 'x-fake-signature': t.fake.sign(body2) })).statusCode).toBe(200);
    expect(Number((await t.ctx.db.query(`SELECT count(*)::int AS n FROM payments WHERE provider_ref='pay_100'`)).rows[0].n)).toBe(1);
    // Refund notified by the provider.
    const rb = JSON.stringify({ id: 'evt_102', type: 'payment.refunded', data: { ref: 'pay_100', refund_ref: 're_1', amount_cents: inv.total_cents, currency: 'USD' } });
    await post('fake', rb, { 'x-fake-signature': t.fake.sign(rb) });
    expect((await t.ctx.db.query(`SELECT status, refunded_cents FROM payments WHERE provider_ref='pay_100'`)).rows[0]).toMatchObject({ status: 'refunded', refunded_cents: inv.total_cents });
  });

  it('Paystack adapter through the endpoint (legacy signature)', async () => {
    const inv = await openInvoice('ps+fail@client.test');
    const body = JSON.stringify({ event: 'charge.success', data: { id: 9001, reference: 'gsmc_ref_1', amount: inv.total_cents, currency: 'USD', channel: 'card', metadata: { invoice_id: String(inv.id) } } });
    const sig = createHmac('sha512', 'sk_test_console').update(body).digest('hex');
    expect((await post('paystack', body, { 'x-paystack-signature': sig.replace(/.$/, sig.endsWith('0') ? '1' : '0') })).statusCode).toBe(401);
    const r = await post('paystack', body, { 'x-paystack-signature': sig });
    expect(r.json()).toEqual({ ok: true, duplicate: false });
    const pay = (await req(t, owner, 'GET', `/api/payments?provider=paystack`)).json().items[0];
    expect(pay).toMatchObject({ provider_ref: 'gsmc_ref_1', status: 'succeeded', invoice_id: inv.id, method: 'card' });
    expect((await post('paystack', body, { 'x-paystack-signature': sig })).json().duplicate).toBe(true);
  });

  it('unconfigured providers are not found; rejections are audited without secrets', async () => {
    expect((await post('polar', '{}', {})).statusCode).toBe(404);
    expect((await post('stripe', '{}', {})).statusCode).toBe(404);
    const rows = (await t.ctx.db.query(`SELECT details::text AS d FROM audit_log WHERE action='webhook.rejected'`)).rows;
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(r.d).not.toMatch(/sk_test/);
  });

  it('settings never return secrets and refuse enabling an unconfigured provider', async () => {
    const s = (await req(t, owner, 'GET', '/api/settings')).json();
    expect(s.providers.paystack).toEqual({ enabled: false, configured: true });
    expect(s.providers.polar).toEqual({ enabled: false, configured: false });
    expect(JSON.stringify(s)).not.toMatch(/sk_test/);
    expect((await req(t, owner, 'PUT', '/api/settings', { providers: { polar: { enabled: true } } })).json().code).toBe('provider_not_configured');
    const ok = (await req(t, owner, 'PUT', '/api/settings', { providers: { paystack: { enabled: true, configured: false } }, dunning: { retry_days: [2, 5], suspend_after_days: 10 }, invoice_prefix: 'GC' })).json();
    expect(ok).toMatchObject({ providers: { paystack: { enabled: true, configured: true } }, dunning: { retry_days: [2, 5], suspend_after_days: 10 }, invoice_prefix: 'GC', trial_days: 14 });
    expect((await req(t, owner, 'PUT', '/api/settings', { dunning: { retry_days: [5, 2] } })).statusCode).toBe(422);
  });
});
