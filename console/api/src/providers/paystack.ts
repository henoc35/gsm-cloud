/**
 * Paystack (cards and mobile money, incl. XOF in Côte d'Ivoire). [P-1] Not yet tested with a real Paystack account.
 *
 * Environment: PAYSTACK_SECRET_KEY (sk_…), optional PAYSTACK_WEBHOOK_SECRET (whsec_…, newer signing secret).
 *
 * Webhook signature — https://paystack.com/docs/v2/developer-tools/integration/webhooks
 *   Newer header Paystack-Signature: "t=<unix>,v1=<whk_key id>:<hex>" (two v1 during a rotation);
 *     v1 = hex(HMAC-SHA512(whole signing secret incl. "whsec_", "<t>.<raw body>")), |now - t| ≤ 300 s.
 *   Legacy header x-paystack-signature (deprecated, still sent): hex(HMAC-SHA512(secret key, raw body)).
 *   The newer header is used when both it and PAYSTACK_WEBHOOK_SECRET are present.
 * Initialise — https://paystack.com/docs/api/transaction/#initialize (POST /transaction/initialize, amount in subunits)
 * Refund — https://paystack.com/docs/api/refund/#create (POST /refund {transaction, amount})
 * Recurring charge — https://paystack.com/docs/api/transaction/#charge-authorization (authorization_code saved as
 *   the subscription's provider_ref "AUTH_…")
 * Events used: charge.success, refund.processed. Our cents are the provider's subunits (×100), for XOF too.
 */
import { createHmac } from 'node:crypto';
import { randomToken, safeEqual } from '../lib/crypto.js';
import { callJson, header, ProviderError, type ChargeResult, type FetchFn, type PaymentMethod, type PaymentProvider, type ProviderEvent, type WebhookInput } from './types.js';
import { t } from '../lib/i18n.js';

const API = 'https://api.paystack.co';
const TOLERANCE_S = 300;

export function verifyPaystackSignature(opts: { secretKey?: string; webhookSecret?: string }, headers: WebhookInput['headers'], rawBody: Buffer, now: Date): boolean {
  const modern = header(headers, 'paystack-signature');
  if (modern && opts.webhookSecret) {
    const fields = modern.split(',').map((p) => p.trim());
    const t = fields.find((f) => f.startsWith('t='))?.slice(2);
    if (!t || !/^\d{1,12}$/.test(t) || Math.abs(now.getTime() / 1000 - Number(t)) > TOLERANCE_S) return false;
    const expected = createHmac('sha512', opts.webhookSecret).update(Buffer.concat([Buffer.from(`${t}.`, 'utf8'), rawBody])).digest('hex');
    return fields.filter((f) => f.startsWith('v1=')).map((f) => f.slice(3).split(':').pop() ?? '').some((s) => safeEqual(s, expected));
  }
  const legacy = header(headers, 'x-paystack-signature');
  if (!legacy || !opts.secretKey) return false;
  return safeEqual(legacy, createHmac('sha512', opts.secretKey).update(rawBody).digest('hex'));
}

const methodOf = (channel: unknown): PaymentMethod => channel === 'mobile_money' ? 'mobile_money' : channel === 'bank' || channel === 'bank_transfer' ? 'bank' : 'card';

export class PaystackProvider implements PaymentProvider {
  readonly name = 'paystack' as const;
  readonly methods = ['card', 'mobile_money'] as PaymentProvider['methods'];
  readonly currencies = ['XOF', 'USD', 'NGN', 'GHS', 'KES', 'ZAR'];
  constructor(private env: NodeJS.ProcessEnv = process.env, private f: FetchFn = fetch) {}

  private auth() { return { authorization: `Bearer ${this.env.PAYSTACK_SECRET_KEY}` }; }
  configured() { return !!this.env.PAYSTACK_SECRET_KEY; }

  async createCheckout(req: Parameters<PaymentProvider['createCheckout']>[0]) {
    const reference = `gsmc_${req.invoice.id}_${randomToken(6)}`;
    const r = await callJson('paystack', this.f, `${API}/transaction/initialize`, {
      headers: this.auth(),
      body: { email: req.customer.email, amount: req.invoice.total_cents, currency: req.invoice.currency, reference, callback_url: req.successUrl,
        metadata: { invoice_id: String(req.invoice.id), invoice_number: req.invoice.number, customer_id: String(req.customer.id) } },
    });
    const url = r?.data?.authorization_url;
    if (!r?.status || !url) throw new ProviderError('paystack', t('Unexpected answer from Paystack'));
    return { url: String(url), provider_ref: String(r.data.reference ?? reference) };
  }

  verifyWebhook(input: WebhookInput) {
    return verifyPaystackSignature({ secretKey: this.env.PAYSTACK_SECRET_KEY, webhookSecret: this.env.PAYSTACK_WEBHOOK_SECRET }, input.headers, input.rawBody, input.now);
  }

  async parseWebhook(input: WebhookInput) {
    const b = JSON.parse(input.rawBody.toString('utf8'));
    const d = b.data ?? {};
    const events: ProviderEvent[] = [];
    let meta = d.metadata;
    if (typeof meta === 'string') { try { meta = JSON.parse(meta); } catch { meta = {}; } }
    if (b.event === 'charge.success') {
      events.push({ type: 'payment.succeeded', provider_ref: String(d.reference), invoice_id: Number(meta?.invoice_id) || null, amount_cents: Number(d.amount ?? 0), currency: String(d.currency ?? 'XOF'), method: methodOf(d.channel) });
    } else if (b.event === 'refund.processed') {
      events.push({ type: 'payment.refunded', provider_ref: String(d.transaction_reference ?? d.transaction?.reference ?? ''), refund_ref: String(d.id ?? d.refund_reference ?? ''), amount_cents: Number(d.amount ?? 0), currency: String(d.currency ?? 'XOF') });
    }
    // Paystack sends no event id: the event name and the object id identify a delivery.
    return { event_id: `${b.event}:${d.id ?? d.reference ?? ''}`, type: String(b.event), events };
  }

  async refund(payment: { provider_ref: string | null }, amount_cents: number) {
    if (!payment.provider_ref) throw new ProviderError('paystack', t('Payment without a Paystack reference'));
    const r = await callJson('paystack', this.f, `${API}/refund`, { headers: this.auth(), body: { transaction: payment.provider_ref, amount: amount_cents } });
    return { provider_ref: r?.data?.id ? String(r.data.id) : null, status: 'pending' as const };
  }

  async charge(invoice: { id: number; total_cents: number; currency: string }, customer: { email: string }, subscriptionRef: string | null): Promise<ChargeResult> {
    if (!subscriptionRef?.startsWith('AUTH_')) return { status: 'pending', provider_ref: null, method: 'card' };
    const reference = `gsmc_${invoice.id}_${randomToken(6)}`;
    try {
      const r = await callJson('paystack', this.f, `${API}/transaction/charge_authorization`, {
        headers: this.auth(), body: { authorization_code: subscriptionRef, email: customer.email, amount: invoice.total_cents, currency: invoice.currency, reference, metadata: { invoice_id: String(invoice.id) } },
      });
      const st = r?.data?.status;
      if (st === 'success') return { status: 'succeeded', provider_ref: String(r.data.reference ?? reference), method: methodOf(r.data.channel) };
      if (st === 'failed') return { status: 'failed', provider_ref: reference, method: 'card', failure_reason: String(r.data.gateway_response ?? t('Payment refused')).slice(0, 120) };
      return { status: 'pending', provider_ref: reference, method: 'card' };
    } catch (e) {
      return { status: 'failed', provider_ref: reference, method: 'card', failure_reason: (e as Error).message };
    }
  }
}
