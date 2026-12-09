/**
 * Paddle Billing (cards, merchant of record). [P-1] Not yet tested with a real Paddle account.
 *
 * Environment: PADDLE_API_KEY, PADDLE_WEBHOOK_SECRET (notification destination secret key), PADDLE_PRODUCT_ID
 * (product for non-catalogue invoice prices), PADDLE_ENV=sandbox|production.
 *
 * Webhook signature — https://developer.paddle.com/webhooks/about/signature-verification
 *   Header Paddle-Signature: "ts=<unix>;h1=<hex>" (several h1 during a secret rotation).
 *   h1 = hex(HMAC-SHA256(secret, "<ts>:<raw body>")). Paddle's SDKs tolerate 5 s; we allow 60 s of clock skew
 *   (replays are also stopped by the event_id idempotency table).
 * Transaction (checkout) — https://developer.paddle.com/api-reference/transactions/create-transaction (POST /transactions)
 * Refund — https://developer.paddle.com/api-reference/adjustments/create-adjustment (POST /adjustments, action=refund;
 *   type=full, or partial with items[{item_id, type: partial, amount}])
 * Events used: transaction.completed, transaction.payment_failed, adjustment.updated (refund approved).
 */
import { createHmac } from 'node:crypto';
import { safeEqual } from '../lib/crypto.js';
import { callJson, header, ProviderError, type FetchFn, type PaymentProvider, type ProviderEvent, type WebhookInput } from './types.js';
import { t } from '../lib/i18n.js';

const TOLERANCE_S = 60;

export function verifyPaddleSignature(secret: string, sigHeader: string | undefined, rawBody: Buffer, now: Date): boolean {
  if (!sigHeader) return false;
  const parts = sigHeader.split(';').map((p) => p.trim().split('='));
  const ts = parts.find(([k]) => k === 'ts')?.[1];
  const h1s = parts.filter(([k]) => k === 'h1').map(([, v]) => v ?? '');
  if (!ts || !/^\d{1,12}$/.test(ts) || !h1s.length) return false;
  if (Math.abs(now.getTime() / 1000 - Number(ts)) > TOLERANCE_S) return false;
  const expected = createHmac('sha256', secret).update(Buffer.concat([Buffer.from(`${ts}:`, 'utf8'), rawBody])).digest('hex');
  return h1s.some((h) => safeEqual(h, expected));
}

export class PaddleProvider implements PaymentProvider {
  readonly name = 'paddle' as const;
  readonly methods = ['card'] as PaymentProvider['methods'];
  readonly currencies = ['USD', 'EUR'];
  constructor(private env: NodeJS.ProcessEnv = process.env, private f: FetchFn = fetch) {}

  private get base() { return this.env.PADDLE_ENV === 'sandbox' ? 'https://sandbox-api.paddle.com' : 'https://api.paddle.com'; }
  private auth() { return { authorization: `Bearer ${this.env.PADDLE_API_KEY}` }; }
  configured() { return !!(this.env.PADDLE_API_KEY && this.env.PADDLE_WEBHOOK_SECRET && this.env.PADDLE_PRODUCT_ID); }

  async createCheckout(req: Parameters<PaymentProvider['createCheckout']>[0]) {
    const r = await callJson('paddle', this.f, `${this.base}/transactions`, {
      headers: this.auth(),
      body: {
        items: [{ quantity: 1, price: { product_id: this.env.PADDLE_PRODUCT_ID, description: t('Invoice {number}', { number: req.invoice.number }), name: t('Invoice {number}', { number: req.invoice.number }),
          unit_price: { amount: String(req.invoice.total_cents), currency_code: req.invoice.currency } } }],
        currency_code: req.invoice.currency,
        custom_data: { invoice_id: String(req.invoice.id), customer_id: String(req.customer.id) },
        collection_mode: 'automatic',
      },
    });
    const url = r?.data?.checkout?.url;
    if (!url || !r?.data?.id) throw new ProviderError('paddle', t('Unexpected answer from Paddle'));
    return { url: String(url), provider_ref: String(r.data.id) };
  }

  verifyWebhook(input: WebhookInput) {
    const secret = this.env.PADDLE_WEBHOOK_SECRET;
    return !!secret && verifyPaddleSignature(secret, header(input.headers, 'paddle-signature'), input.rawBody, input.now);
  }

  async parseWebhook(input: WebhookInput) {
    const b = JSON.parse(input.rawBody.toString('utf8'));
    const d = b.data ?? {};
    const events: ProviderEvent[] = [];
    const invoiceId = Number(d.custom_data?.invoice_id) || null;
    const total = Number(d.details?.totals?.grand_total ?? d.details?.totals?.total ?? 0);
    const currency = String(d.currency_code ?? 'USD');
    if (b.event_type === 'transaction.completed') {
      events.push({ type: 'payment.succeeded', provider_ref: String(d.id), invoice_id: invoiceId, amount_cents: total, currency, method: 'card' });
    } else if (b.event_type === 'transaction.payment_failed') {
      const err = d.payments?.[0]?.error_code;
      events.push({ type: 'payment.failed', provider_ref: String(d.id), invoice_id: invoiceId, amount_cents: total, currency, method: 'card', failure_reason: err ? `Refus Paddle : ${String(err).slice(0, 60)}` : t('Payment refused by Paddle') });
    } else if ((b.event_type === 'adjustment.updated' || b.event_type === 'adjustment.created') && d.action === 'refund' && d.status === 'approved') {
      events.push({ type: 'payment.refunded', provider_ref: String(d.transaction_id), refund_ref: String(d.id), amount_cents: Number(d.totals?.total ?? 0), currency });
    }
    return { event_id: String(b.event_id ?? b.notification_id ?? ''), type: String(b.event_type), events };
  }

  async refund(payment: { provider_ref: string | null; amount_cents: number }, amount_cents: number, reason: string) {
    if (!payment.provider_ref) throw new ProviderError('paddle', t('Payment without a Paddle reference'));
    let body: Record<string, unknown> = { action: 'refund', type: 'full', transaction_id: payment.provider_ref, reason: reason.slice(0, 200) };
    if (amount_cents < payment.amount_cents) {
      const t = await callJson('paddle', this.f, `${this.base}/transactions/${encodeURIComponent(payment.provider_ref)}`, { method: 'GET', headers: this.auth() });
      const item = t?.data?.details?.line_items?.[0]?.id;
      if (!item) throw new ProviderError('paddle', t('Paddle transaction without a refundable line'));
      body = { ...body, type: 'partial', items: [{ item_id: item, type: 'partial', amount: String(amount_cents) }] };
    }
    const r = await callJson('paddle', this.f, `${this.base}/adjustments`, { headers: this.auth(), body });
    return { provider_ref: r?.data?.id ? String(r.data.id) : null, status: 'pending' as const };
  }
}
