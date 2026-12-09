/**
 * CinetPay (mobile money in XOF: Orange Money, MTN MoMo, Moov, Wave…). [P-1] Not yet tested with a real CinetPay account.
 *
 * Environment: CINETPAY_API_KEY, CINETPAY_SITE_ID, CINETPAY_SECRET_KEY (HMAC key of the notifications).
 *
 * Notification signature — https://docs.cinetpay.com/api/1.0-en/checkout/hmac
 *   Header x-token = hex(HMAC-SHA256(secret key, concatenation of the form fields, in this order:
 *   cpm_site_id cpm_trans_id cpm_trans_date cpm_amount cpm_currency signature payment_method cel_phone_num
 *   cpm_phone_prefixe cpm_language cpm_version cpm_payment_config cpm_page_action cpm_custom cpm_designation cpm_error_message)).
 * Notification handling — https://docs.cinetpay.com/api/1.0-en/checkout/notification
 *   The notification is only a trigger: the status is read from POST /v2/payment/check {apikey, site_id, transaction_id}
 *   (code "00"/ACCEPTED = paid, REFUSED = failed, WAITING_FOR_CUSTOMER = not final, ignored).
 * Initialisation — https://docs.cinetpay.com/api/1.0-en/checkout/initialisation (POST /v2/payment; XOF amount must be a
 *   multiple of 5).
 * Refunds: CinetPay offers no refund API for checkout payments; refunds are made from the CinetPay dashboard and
 *   recorded in the console ("manual").
 */
import { createHmac } from 'node:crypto';
import { randomToken, safeEqual } from '../lib/crypto.js';
import { callJson, header, ProviderError, type FetchFn, type PaymentProvider, type ProviderEvent, type WebhookInput } from './types.js';
import { t } from '../lib/i18n.js';

const API = 'https://api-checkout.cinetpay.com/v2';
export const CINETPAY_FIELDS = ['cpm_site_id', 'cpm_trans_id', 'cpm_trans_date', 'cpm_amount', 'cpm_currency', 'signature', 'payment_method', 'cel_phone_num',
  'cpm_phone_prefixe', 'cpm_language', 'cpm_version', 'cpm_payment_config', 'cpm_page_action', 'cpm_custom', 'cpm_designation', 'cpm_error_message'] as const;

export function parseForm(raw: Buffer): Record<string, string> {
  const text = raw.toString('utf8');
  if (text.trim().startsWith('{')) {
    try { const j = JSON.parse(text); return Object.fromEntries(Object.entries(j).map(([k, v]) => [k, v == null ? '' : String(v)])); } catch { return {}; }
  }
  return Object.fromEntries(new URLSearchParams(text));
}

export function cinetpayToken(secret: string, fields: Record<string, string>): string {
  return createHmac('sha256', secret).update(CINETPAY_FIELDS.map((k) => fields[k] ?? '').join('')).digest('hex');
}

/** Our cents → whole XOF rounded up to a multiple of 5 (CinetPay rule). Other currencies: whole units. */
export function cinetpayAmount(cents: number, currency: string): number {
  const units = Math.ceil(cents / 100);
  return currency === 'XOF' || currency === 'XAF' ? Math.ceil(units / 5) * 5 : units;
}

export class CinetPayProvider implements PaymentProvider {
  readonly name = 'cinetpay' as const;
  readonly methods = ['mobile_money'] as PaymentProvider['methods'];
  readonly currencies = ['XOF', 'XAF'];
  constructor(private env: NodeJS.ProcessEnv = process.env, private f: FetchFn = fetch) {}

  configured() { return !!(this.env.CINETPAY_API_KEY && this.env.CINETPAY_SITE_ID && this.env.CINETPAY_SECRET_KEY); }

  async createCheckout(req: Parameters<PaymentProvider['createCheckout']>[0]) {
    if (!this.currencies.includes(req.invoice.currency)) throw new ProviderError('cinetpay', t('CinetPay only accepts invoices in XOF or XAF here'));
    const transaction_id = `gsmc${req.invoice.id}x${randomToken(6).replace(/[^A-Za-z0-9]/g, '')}`;
    const r = await callJson('cinetpay', this.f, `${API}/payment`, {
      body: {
        apikey: this.env.CINETPAY_API_KEY, site_id: this.env.CINETPAY_SITE_ID, transaction_id,
        amount: cinetpayAmount(req.invoice.total_cents, req.invoice.currency), currency: req.invoice.currency,
        description: t('Invoice {number}', { number: req.invoice.number }).replace(/[#/$_&]/g, ' '),
        notify_url: req.notifyUrl, return_url: req.successUrl, channels: 'MOBILE_MONEY', lang: 'fr', metadata: String(req.invoice.id),
      },
    });
    const url = r?.data?.payment_url;
    if (!url) throw new ProviderError('cinetpay', t('Unexpected answer from CinetPay'));
    return { url: String(url), provider_ref: transaction_id };
  }

  verifyWebhook(input: WebhookInput) {
    const secret = this.env.CINETPAY_SECRET_KEY;
    const token = header(input.headers, 'x-token');
    if (!secret || !token) return false;
    const fields = parseForm(input.rawBody);
    if (this.env.CINETPAY_SITE_ID && fields.cpm_site_id !== this.env.CINETPAY_SITE_ID) return false;
    return safeEqual(token, cinetpayToken(secret, fields));
  }

  async parseWebhook(input: WebhookInput) {
    const fields = parseForm(input.rawBody);
    const tx = fields.cpm_trans_id;
    if (!tx) return { event_id: '', type: 'invalid', events: [] };
    const r = await callJson('cinetpay', this.f, `${API}/payment/check`, { body: { apikey: this.env.CINETPAY_API_KEY, site_id: this.env.CINETPAY_SITE_ID, transaction_id: tx } });
    const d = r?.data ?? {};
    const status = String(d.status ?? '');
    const currency = String(d.currency ?? fields.cpm_currency ?? 'XOF');
    const amount_cents = Math.round(Number(d.amount ?? fields.cpm_amount ?? 0) * 100);
    const invoice_id = Number(d.metadata ?? fields.cpm_custom) || null;
    const events: ProviderEvent[] = [];
    if (r?.code === '00' && status === 'ACCEPTED') events.push({ type: 'payment.succeeded', provider_ref: tx, invoice_id, amount_cents, currency, method: 'mobile_money' });
    else if (status === 'REFUSED') events.push({ type: 'payment.failed', provider_ref: tx, invoice_id, amount_cents, currency, method: 'mobile_money', failure_reason: String(fields.cpm_error_message || r?.message || t('Payment refused')).slice(0, 120) });
    // The final status is part of the key: a WAITING notification never blocks the later ACCEPTED one.
    return { event_id: `${tx}:${status || 'unknown'}`, type: status || 'unknown', events };
  }

  async refund() {
    return { provider_ref: null, status: 'manual' as const };
  }
}
