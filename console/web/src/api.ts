import { QueryClient } from '@tanstack/react-query';
import { t } from './i18n';

/** Error thrown for any non-2xx answer; `message` is the API's French `{error}` text. */
export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string, public data?: any) { super(message); }
}

/** CSRF token from GET /api/auth/me, echoed in X-CSRF on every non-GET request. */
let csrf: string | null = null;
export const setCsrf = (v: string | null) => { csrf = v; };

/** Paths that legitimately answer 401 while signed out (no redirect loop). */
const AUTH_FLOW = /^\/auth\/(me|login\/|passkey\/)/;

export async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (method !== 'GET' && method !== 'HEAD' && csrf) headers['x-csrf'] = csrf;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method, credentials: 'same-origin', headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, t('Cannot reach the server. Check your connection.'));
  }
  const text = await res.text();
  let data: any = null;
  if (text) { try { data = JSON.parse(text); } catch { data = text; } }
  // Sign-in steps, 2FA enrolment and /auth/me rotate the session: any answer carrying `csrf` updates the token.
  if (res.ok && data && typeof data === 'object' && typeof data.csrf === 'string') csrf = data.csrf;
  if (res.status === 401 && !AUTH_FLOW.test(path)) {
    // Session expired or revoked: drop cached state and go back to sign-in.
    queryClient.setQueryData(['me'], null);
    queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' });
    if (!location.pathname.startsWith('/connexion')) location.assign(`/connexion?next=${encodeURIComponent(location.pathname + location.search)}`);
  }
  if (!res.ok) {
    const msg = typeof data === 'object' && data?.error ? data.error
      : res.status === 403 ? t('Your role does not allow this action.')
      : res.status === 404 ? t('Item not found.')
      : res.status === 429 ? t('Too many attempts. Try again in a few minutes.')
      : t('Error {status}', { status: res.status });
    throw new ApiError(res.status, msg, data?.code, data);
  }
  return data as T;
}

export const get = <T = any>(path: string) => api<T>('GET', path);
export const post = <T = any>(path: string, body: unknown = {}) => api<T>('POST', path, body);
export const patch = <T = any>(path: string, body: unknown) => api<T>('PATCH', path, body);
export const put = <T = any>(path: string, body: unknown) => api<T>('PUT', path, body);
export const del = <T = any>(path: string) => api<T>('DELETE', path);

/** Builds a query string, skipping empty values. */
export function qs(params: Record<string, string | number | boolean | null | undefined>) {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== '' && v != null && v !== false) u.set(k, String(v));
  const s = u.toString();
  return s ? `?${s}` : '';
}

export interface Page<T> { items: T[]; total: number; page: number; per_page: number }
/** Some endpoints answer a bare array, list endpoints answer `{items}`: accept both. */
export const items = <T,>(d: T[] | Page<T> | null | undefined): T[] => (Array.isArray(d) ? d : d?.items ?? []);

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: (n, e) => !(e instanceof ApiError && e.status > 0 && e.status < 500) && n < 2, staleTime: 10_000, refetchOnWindowFocus: true },
  },
});

// ---------- contract types ----------
export type Role = 'owner' | 'admin' | 'support' | 'finance' | 'readonly';
export interface Staff { id: string | number; email: string; name: string; role: Role; mfa: { totp: boolean; passkeys: number } }
/** `stage`: "mfa" = e-mail code done, second factor pending; "enrol" = must enrol a second factor; "full" = signed in. */
export interface MeAnswer { staff: Staff; csrf: string; stage?: 'mfa' | 'enrol' | 'full' }

export type CustomerStatus = 'trialing' | 'active' | 'past_due' | 'suspended' | 'closed';
export interface Customer {
  id: string | number; email: string; name: string; company: string | null; country: string | null; phone: string | null;
  status: CustomerStatus; created_at: string; last_login_at: string | null; mfa_enabled: boolean;
  plan: { code: string; name: string } | null; servers_count: number; mrr_cents: number; currency: string; tags: string[]; notes_count: number;
  suspend_reason?: string | null; closed_at?: string | null; purge_after?: string | null; is_demo?: boolean;
}
export interface Plan { id: string | number; code: string; name: string; base_cents: number; included_servers: number; extra_server_cents: number; currency: string; interval: 'month' | 'year'; active: boolean; edition: 'cloud' | 'hosting' }
export interface Subscription {
  id: string | number; customer_id: string | number; customer: CustomerRef; plan: Plan; status: 'trialing' | 'active' | 'past_due' | 'canceled' | string; canceled_at?: string | null; servers_billed: number; amount_cents: number; currency: string;
  current_period_start: string; current_period_end: string; cancel_at_period_end: boolean; provider: string; provider_ref: string | null;
}
/** `customer` on invoices, payments, servers and panels: an object or an id depending on the endpoint. */
export type CustomerRef = { id: string | number; email?: string; name?: string; company?: string | null } | string | number | null;
export interface InvoiceLine { label: string; quantity: number; unit_cents: number; total_cents: number }
export interface Invoice {
  id: string | number; number: string; customer: CustomerRef; status: 'draft' | 'open' | 'paid' | 'void' | 'uncollectible'; total_cents: number; currency: string;
  issued_at: string | null; due_at: string | null; paid_at: string | null; lines: InvoiceLine[]; pdf_url: string | null;
  subscription_id?: string | number | null; period_start?: string | null; period_end?: string | null; attempts?: number; next_attempt_at?: string | null;
}
export interface Payment {
  id: string | number; customer: CustomerRef; invoice_id: string | number | null; amount_cents: number; refunded_cents?: number; currency: string; provider: string; provider_ref: string | null;
  method: 'card' | 'mobile_money' | 'bank' | 'manual'; status: 'succeeded' | 'failed' | 'refunded' | 'pending'; created_at: string; failure_reason: string | null;
}
export interface Server {
  id: string | number; customer: CustomerRef; name: string; ip: string; region: string; status: 'online' | 'offline' | 'provisioning' | 'error';
  agent_version: string | null; panel_version: string | null; sites_count: number; cpu_pct: number | null; mem_pct: number | null; disk_pct: number | null; last_seen_at: string | null;
}
export type PanelStatus = 'provisioning' | 'running' | 'upgrading' | 'restarting' | 'offline' | 'error';
export interface Panel {
  id: string | number; customer: CustomerRef; url: string; version: string; target_version?: string | null; status: PanelStatus | string; region: string;
  read_only?: boolean; last_seen_at?: string | null; created_at: string; servers_count?: number; token_set?: boolean;
}
export interface Licence {
  id: string | number; licence_id: string; licensee: string; customer_id: string | number | null; edition: 'hosting'; max_servers: number; features: string[];
  issued_at: string | null; expires_at: string | null; status: 'pending' | 'active' | 'expired' | 'revoked' | string; servers_reported: number | null;
  /** Beyond the contract's Licence shape (sent by console/api): `has_file` = signed file uploaded; `request` on GET /:id and POST. */
  has_file?: boolean; request?: any; kid?: string | null; revoked_at?: string | null; revoke_reason?: string | null;
}
export interface Alert { id: string | number; level: 'info' | 'warning' | 'critical' | string; kind: string; message: string; target: string | null; created_at: string; resolved_at: string | null }
/** `actor`: staff e-mail, or "system:<job>". */
export interface AuditEntry { id: string | number; at: string; actor_id: string | number | null; actor: string | null; action: string; target: string | null; ip: string | null; details: unknown }
export interface Note { id: string | number; body: string; author: { id: string | number | null; name: string }; created_at: string }
export interface CustomerEvent { id: string | number; type: string; message: string; details: unknown; visible_to_customer: boolean; created_at: string }
export interface CustomerDetail extends Customer {
  subscription: Subscription | null; servers: Server[]; invoices: Invoice[]; payments: Payment[]; notes: Note[]; events: CustomerEvent[]; panels: Panel[];
  credit_balance_cents: number; credit_balance: { currency: string; cents: number }[];
}
export interface StaffMember extends Staff { disabled: boolean; last_login_at: string | null; invited: boolean; created_at: string }
export interface Proration {
  preview: boolean; credit_cents: number; charge_cents: number; net_cents: number; invoice_id: string | number | null; credit_id: string | number | null;
  new_amount_cents: number; currency: string; servers: number; period_start: string; period_end: string;
}
export interface Dashboard {
  /** MRR in the default currency only; `mrr` lists every currency (never converted nor summed). */
  mrr_cents: number; currency: string; mrr: { currency: string; cents: number }[];
  customers: { total: number; active: number; trialing: number; past_due: number; suspended: number; closed: number };
  servers: { total: number; online: number; offline: number };
  signups_30d: { date: string; count: number }[]; revenue_30d: { date: string; currency: string; cents: number }[];
  churn_rate_30d: number; failed_payments_7d: number; open_alerts: number;
}
export interface Settings {
  company: { name: string; address: string; tax_id: string }; invoice_prefix: string; default_currency: string;
  providers: Record<'polar' | 'paddle' | 'paystack' | 'cinetpay', { enabled: boolean; configured?: boolean }>;
  trial_days: number; dunning: { retry_days: number[]; suspend_after_days: number };
}
