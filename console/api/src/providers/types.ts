import { t } from '../lib/i18n.js';
/**
 * Payment providers behind one interface. Amounts are integer cents of the invoice currency on our side; each
 * adapter converts to what its provider expects. Secrets come only from environment variables: they are never
 * stored in the database, returned by the API, or written to a log or an error message.
 */
export type ProviderName = 'polar' | 'paddle' | 'paystack' | 'cinetpay' | 'fake';
export type PaymentMethod = 'card' | 'mobile_money' | 'bank' | 'manual';
export const REAL_PROVIDERS = ['polar', 'paddle', 'paystack', 'cinetpay'] as const;

export interface CheckoutRequest {
  invoice: { id: number; number: string; total_cents: number; currency: string };
  customer: { id: number; email: string; name: string; country: string | null; phone: string | null };
  successUrl: string;
  cancelUrl: string;
  /** Where the provider posts its notifications (our /api/webhooks/:provider). */
  notifyUrl: string;
}
export interface Checkout { url: string; provider_ref: string }

export interface WebhookInput {
  headers: Record<string, string | string[] | undefined>;
  /** Exact bytes received: signatures are computed over them, never over re-serialised JSON. */
  rawBody: Buffer;
  now: Date;
}

/** Provider events, normalised. invoice_id comes from the metadata we attach to each checkout. */
export type ProviderEvent =
  | { type: 'payment.succeeded'; provider_ref: string; invoice_id: number | null; amount_cents: number; currency: string; method: PaymentMethod }
  | { type: 'payment.failed'; provider_ref: string; invoice_id: number | null; amount_cents: number; currency: string; method: PaymentMethod; failure_reason: string }
  | { type: 'payment.refunded'; provider_ref: string; refund_ref: string; amount_cents: number; currency: string };

export interface ParsedWebhook {
  /** Provider's event id (idempotency key). */
  event_id: string;
  /** Provider's own event type, for the record. */
  type: string;
  events: ProviderEvent[];
}

export interface ChargeResult { status: 'succeeded' | 'failed' | 'pending'; provider_ref: string | null; method: PaymentMethod; failure_reason?: string }

export interface PaymentProvider {
  readonly name: ProviderName;
  readonly methods: PaymentMethod[];
  /** Currencies accepted (ISO 4217). */
  readonly currencies: string[];
  /** true when the environment variables it needs are set. */
  configured(): boolean;
  createCheckout(req: CheckoutRequest): Promise<Checkout>;
  /** Checks the signature only (constant-time). Never throws. */
  verifyWebhook(input: WebhookInput): boolean;
  /** Parses a webhook whose signature was verified. May call the provider's API to confirm (CinetPay). */
  parseWebhook(input: WebhookInput): Promise<ParsedWebhook>;
  /** Refunds a captured payment. manual: the provider has no refund API; the refund is done in its dashboard. */
  refund(payment: { provider_ref: string | null; amount_cents: number; currency: string }, amount_cents: number, reason: string): Promise<{ provider_ref: string | null; status: 'succeeded' | 'pending' | 'manual' }>;
  /** Off-session charge of a saved payment method, when the provider supports it (dunning retries). */
  charge?(invoice: { id: number; number: string; total_cents: number; currency: string }, customer: { id: number; email: string }, subscriptionRef: string | null): Promise<ChargeResult>;
}

/** Provider API failure: the message is generic (never echoes a secret or a raw provider body). */
export class ProviderError extends Error {
  constructor(public provider: ProviderName, message: string, public status?: number) { super(message); }
}

export type FetchFn = typeof fetch;

export const header = (h: WebhookInput['headers'], name: string): string | undefined => {
  const v = h[name.toLowerCase()];
  return Array.isArray(v) ? v[0] : v;
};

/** JSON call to a provider API; errors carry the HTTP status only. */
export async function callJson(provider: ProviderName, f: FetchFn, url: string, init: { method?: string; headers?: Record<string, string>; body?: unknown }): Promise<any> {
  let res: Response;
  try {
    res = await f(url, {
      method: init.method ?? 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', ...init.headers },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new ProviderError(provider, t('Provider {provider} is not answering', { provider }));
  }
  const text = await res.text();
  let json: any = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  if (!res.ok) throw new ProviderError(provider, t('Provider {provider} refused the request (HTTP {status})', { provider, status: res.status }), res.status);
  return json;
}
