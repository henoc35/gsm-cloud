/**
 * Customer portal client: calls /api/portal/* with the customer session (cookie nvc_session) and its CSRF value.
 * Kept apart from the staff console client, whose 401 handling sends people to the staff sign-in page.
 */
import { ApiError, queryClient } from '../api';
import { t } from '../i18n';

let csrf: string | null = null;
export const setPortalCsrf = (v: string | null) => { csrf = v; };

const PUBLIC = /^\/(me|signup|login\/|plans)/;

export async function papi<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (method !== 'GET' && csrf) headers['x-csrf'] = csrf;
  let res: Response;
  try {
    res = await fetch(`/api/portal${path}`, { method, credentials: 'same-origin', headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, t('Cannot reach the server. Check your connection.'));
  }
  const text = await res.text();
  let data: any = null;
  if (text) { try { data = JSON.parse(text); } catch { data = text; } }
  if (res.ok && data && typeof data === 'object' && typeof data.csrf === 'string') csrf = data.csrf;
  if (res.status === 401 && !PUBLIC.test(path)) {
    queryClient.setQueryData(['portal-me'], null);
    if (!location.pathname.startsWith('/login')) location.assign(`/login?next=${encodeURIComponent(location.pathname)}`);
  }
  if (!res.ok) {
    const msg = typeof data === 'object' && data?.error ? data.error
      : res.status === 429 ? t('Too many attempts. Try again in a few minutes.')
      : t('Error {status}', { status: res.status });
    throw new ApiError(res.status, msg, data?.code, data);
  }
  return data as T;
}

export const pget = <T = any>(path: string) => papi<T>('GET', path);
export const ppost = <T = any>(path: string, body: unknown = {}) => papi<T>('POST', path, body);

export interface PortalPlan { id: number; code: string; name: string; base_cents: number; included_servers: number; extra_server_cents: number; currency: string; interval: 'month' | 'year' }
export interface PortalMe {
  customer: { id: number; email: string; name: string; company: string | null; country: string | null; phone: string | null; status: string; created_at: string; suspend_reason: string | null };
  subscription: null | {
    id: number; status: string; plan: PortalPlan; servers_billed: number; amount_cents: number; currency: string;
    current_period_start: string; current_period_end: string; cancel_at_period_end: boolean; next_amount_cents: number;
  };
  servers_count: number;
  open_invoices: { count: number; cents: number; currency: string | null };
  csrf: string;
}
export interface PortalPanel { id: number; label: string | null; url: string | null; version: string | null; status: string; region: string | null; read_only: boolean; last_seen_at: string | null; created_at: string; servers_count: number }
export interface PortalServer { id: number; panel_id: number; name: string; ip: string | null; region: string | null; status: string; agent_version: string | null; sites_count: number; cpu_pct: number | null; mem_pct: number | null; disk_pct: number | null; last_seen_at: string | null }
export interface PortalInvoice { id: number; number: string; status: string; total_cents: number; currency: string; issued_at: string | null; due_at: string | null; paid_at: string | null; period_start: string | null; period_end: string | null; pdf_url: string; lines: { label: string; quantity: number; unit_cents: number; total_cents: number }[] }
export interface NewPanel { panel: PortalPanel; token: string; install_command: string; console_url: string }
