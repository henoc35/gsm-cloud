/**
 * Polar (cards, merchant of record). [P-1] Not yet tested with a real Polar account.
 *
 * Environment: POLAR_ACCESS_TOKEN (organisation access token, scopes checkouts:write refunds:write),
 * POLAR_WEBHOOK_SECRET (whsec_…), POLAR_PRODUCT_ID (product used for ad-hoc invoice prices), POLAR_SERVER=sandbox|production.
 *
 * Webhook signature — https://polar.sh/docs/integrate/webhooks/delivery
 *   Headers webhook-id, webhook-timestamp, webhook-signature ("v1,<base64>" entries separated by spaces).
 *   Signature = base64(HMAC-SHA256(key, "{webhook-id}.{webhook-timestamp}.{raw body}")), timestamp within 5 minutes.
 *   Key: secrets created since 8 September 2026 follow Standard Webhooks (key = base64-decoded part after "whsec_");
 *   older secrets use the UTF-8 bytes of the whole "whsec_…" string. Both are tried, as Polar's own SDKs do.
 *   Standard Webhooks scheme and test vector: https://docs.svix.com/receiving/verifying-payloads/how-manual
 * Checkout — https://polar.sh/docs/api-reference/checkouts/create-session (POST /v1/checkouts/)
 * Refund — https://polar.sh/docs/api-reference/refunds/create (POST /v1/refunds/, amount in cents, reason enum)
 * Events used: order.paid (payment), order.refunded (refund). Order metadata carries our invoice_id.
 */
import { createHmac } from 'node:crypto';
import { safeEqual } from '../lib/crypto.js';
import { callJson, header, ProviderError, type FetchFn, type PaymentProvider, type ProviderEvent, type WebhookInput } from './types.js';
import { t } from '../lib/i18n.js';

const TOLERANCE_S = 300;

/** Standard Webhooks / Polar signature check, exported for the test vector. */
export function verifyStandardWebhook(secret: string, headers: WebhookInput['headers'], rawBody: Buffer, now: Date): boolean {
  const id = header(headers, 'webhook-id');
  const ts = header(headers, 'webhook-timestamp');
  const sigs = header(headers, 'webhook-signature');
  if (!id || !ts || !sigs || !/^\d{1,12}$/.test(ts)) return false;
  if (Math.abs(now.getTime() / 1000 - Number(ts)) > TOLERANCE_S) return false;
  const keys: Buffer[] = [];
  if (secret.startsWith('whsec_')) {
    try { const k = Buffer.from(secret.slice(6), 'base64'); if (k.length) keys.push(k); } catch { /* not base64 */ }
  }
  keys.push(Buffer.from(secret, 'utf8'));
  const signed = Buffer.concat([Buffer.from(`${id}.${ts}.`, 'utf8'), rawBody]);
  const expected = keys.map((k) => createHmac('sha256', k).update(signed).digest('base64'));
  const given = sigs.split(' ').map((s) => s.trim()).filter((s) => s.startsWith('v1,')).map((s) => s.slice(3));
  return given.some((g) => expected.some((e) => safeEqual(g, e)));
}

export class PolarProvider implements PaymentProvider {
  readonly name = 'polar' as const;
  readonly methods = ['card'] as PaymentProvider['methods'];
  readonly currencies = ['USD'];
  constructor(private env: NodeJS.ProcessEnv = process.env, private f: FetchFn = fetch) {}

  private get base() { return this.env.POLAR_SERVER === 'sandbox' ? 'https://sandbox-api.polar.sh' : 'https://api.polar.sh'; }
  private auth() { return { authorization: `Bearer ${this.env.POLAR_ACCESS_TOKEN}` }; }
  configured() { return !!(this.env.POLAR_ACCESS_TOKEN && this.env.POLAR_WEBHOOK_SECRET && this.env.POLAR_PRODUCT_ID); }

  async createCheckout(req: Parameters<PaymentProvider['createCheckout']>[0]) {
    if (req.invoice.currency !== 'USD') throw new ProviderError('polar', t('Polar only accepts invoices in USD here'));
    const product = this.env.POLAR_PRODUCT_ID!;
    const r = await callJson('polar', this.f, `${this.base}/v1/checkouts/`, {
      headers: this.auth(),
      body: {
        products: [product],
        // Ad-hoc price for this invoice (the catalogue product only names it).
        prices: { [product]: [{ amount_type: 'fixed', price_amount: req.invoice.total_cents, price_currency: 'usd' }] },
        customer_email: req.customer.email,
        external_customer_id: `gsmc-${req.customer.id}`,
        success_url: req.successUrl,
        metadata: { invoice_id: String(req.invoice.id), invoice_number: req.invoice.number },
      },
    });
    if (!r?.url || !r?.id) throw new ProviderError('polar', t('Unexpected answer from Polar'));
    return { url: String(r.url), provider_ref: String(r.id) };
  }

  verifyWebhook(input: WebhookInput) {
    const secret = this.env.POLAR_WEBHOOK_SECRET;
    return !!secret && verifyStandardWebhook(secret, input.headers, input.rawBody, input.now);
  }

  async parseWebhook(input: WebhookInput) {
    const b = JSON.parse(input.rawBody.toString('utf8'));
    const d = b.data ?? {};
    const invoiceId = Number(d.metadata?.invoice_id) || null;
    const events: ProviderEvent[] = [];
    if (b.type === 'order.paid') {
      events.push({ type: 'payment.succeeded', provider_ref: String(d.id), invoice_id: invoiceId, amount_cents: Number(d.total_amount ?? d.amount ?? 0), currency: String(d.currency ?? 'usd').toUpperCase(), method: 'card' });
    } else if (b.type === 'order.refunded') {
      events.push({ type: 'payment.refunded', provider_ref: String(d.id), refund_ref: `${d.id}:${d.refunded_amount ?? ''}`, amount_cents: Number(d.refunded_amount ?? 0), currency: String(d.currency ?? 'usd').toUpperCase() });
    }
    return { event_id: header(input.headers, 'webhook-id') ?? '', type: String(b.type), events };
  }

  async refund(payment: { provider_ref: string | null }, amount_cents: number, reason: string) {
    if (!payment.provider_ref) throw new ProviderError('polar', t('Payment without a Polar reference'));
    const r = await callJson('polar', this.f, `${this.base}/v1/refunds/`, {
      headers: this.auth(),
      body: { order_id: payment.provider_ref, reason: 'customer_request', amount: amount_cents, comment: reason.slice(0, 200) },
    });
    return { provider_ref: r?.id ? String(r.id) : null, status: 'pending' as const };
  }
}
