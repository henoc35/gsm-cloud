/**
 * Fake provider for tests and development. Webhooks are signed with HMAC-SHA256 (hex) of the raw body in the
 * header x-fake-signature, with FAKE_WEBHOOK_SECRET (default "fake-webhook-secret"). Body:
 *   { "id": "evt_1", "type": "payment.succeeded" | "payment.failed" | "payment.refunded",
 *     "data": { "ref": "...", "invoice_id": 1, "amount_cents": 1000, "currency": "USD", "method": "card", "failure_reason": "...", "refund_ref": "..." } }
 * Off-session charges succeed unless the customer's e-mail contains "+fail" or a result is queued in nextCharges.
 */
import { createHmac } from 'node:crypto';
import { safeEqual, randomToken } from '../lib/crypto.js';
import { header, type ChargeResult, type PaymentProvider, type WebhookInput } from './types.js';
import { t } from '../lib/i18n.js';

export class FakeProvider implements PaymentProvider {
  readonly name = 'fake' as const;
  readonly methods = ['card', 'mobile_money'] as PaymentProvider['methods'];
  readonly currencies = ['USD', 'XOF', 'EUR'];
  nextCharges: ChargeResult['status'][] = [];
  refunds: { provider_ref: string | null; amount_cents: number }[] = [];

  constructor(private secret = process.env.FAKE_WEBHOOK_SECRET ?? 'fake-webhook-secret') {}

  configured() { return true; }

  sign(body: string | Buffer) { return createHmac('sha256', this.secret).update(body).digest('hex'); }

  async createCheckout(req: Parameters<PaymentProvider['createCheckout']>[0]) {
    const ref = `fake_chk_${randomToken(9)}`;
    return { url: `${req.successUrl}${req.successUrl.includes('?') ? '&' : '?'}fake_checkout=${ref}`, provider_ref: ref };
  }

  verifyWebhook(input: WebhookInput) {
    const sig = header(input.headers, 'x-fake-signature') ?? '';
    return safeEqual(sig, this.sign(input.rawBody));
  }

  async parseWebhook(input: WebhookInput) {
    const b = JSON.parse(input.rawBody.toString('utf8'));
    const d = b.data ?? {};
    const base = { provider_ref: String(d.ref), amount_cents: Number(d.amount_cents), currency: String(d.currency ?? 'USD') };
    const events = b.type === 'payment.succeeded' ? [{ type: 'payment.succeeded' as const, ...base, invoice_id: d.invoice_id ?? null, method: d.method ?? 'card' }]
      : b.type === 'payment.failed' ? [{ type: 'payment.failed' as const, ...base, invoice_id: d.invoice_id ?? null, method: d.method ?? 'card', failure_reason: String(d.failure_reason ?? t('Payment refused')) }]
        : b.type === 'payment.refunded' ? [{ type: 'payment.refunded' as const, ...base, refund_ref: String(d.refund_ref ?? `${d.ref}_r`) }]
          : [];
    return { event_id: String(b.id), type: String(b.type), events };
  }

  async refund(payment: { provider_ref: string | null }, amount_cents: number) {
    this.refunds.push({ provider_ref: payment.provider_ref, amount_cents });
    return { provider_ref: `fake_re_${randomToken(9)}`, status: 'succeeded' as const };
  }

  async charge(_invoice: { total_cents: number }, customer: { email: string }): Promise<ChargeResult> {
    const forced = this.nextCharges.shift();
    const status = forced ?? (customer.email.includes('+fail') ? 'failed' : 'succeeded');
    return { status, provider_ref: `fake_ch_${randomToken(9)}`, method: 'card', failure_reason: status === 'failed' ? t('Card refused (simulation)') : undefined };
  }
}
