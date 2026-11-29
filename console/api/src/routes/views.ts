/** SQL and shapes of the objects returned by the API (see CONTRACT.md). */
import type { Queryable } from '../db/index.js';

export const customerRef = (r: any, prefix = 'c_') => ({ id: r[`${prefix}id`], email: r[`${prefix}email`], name: r[`${prefix}name`], company: r[`${prefix}company`] ?? null });

// ---------------------------------------------------------------- customers
export const CUSTOMER_SQL = `
  SELECT c.*, sub.plan_code, sub.plan_name, COALESCE(sub.currency, 'USD') AS currency,
    CASE WHEN sub.status IN ('active','past_due') THEN CASE WHEN sub.interval='year' THEN round(sub.amount_cents/12.0)::int ELSE sub.amount_cents END ELSE 0 END AS mrr_cents,
    (SELECT count(*)::int FROM servers s WHERE s.customer_id=c.id AND s.removed_at IS NULL) AS servers_count,
    (SELECT count(*)::int FROM customer_notes n WHERE n.customer_id=c.id) AS notes_count
  FROM customers c
  LEFT JOIN LATERAL (SELECT p.code AS plan_code, p.name AS plan_name, p.interval, s.amount_cents, s.currency, s.status
      FROM subscriptions s JOIN plans p ON p.id=s.plan_id WHERE s.customer_id=c.id AND s.status <> 'canceled' ORDER BY s.id DESC LIMIT 1) sub ON TRUE`;

export const customerView = (r: any) => ({
  id: r.id, email: r.email, name: r.name, company: r.company, country: r.country, phone: r.phone, status: r.status,
  created_at: r.created_at, last_login_at: r.last_login_at, mfa_enabled: r.mfa_enabled,
  plan: r.plan_code ? { code: r.plan_code, name: r.plan_name } : null,
  servers_count: r.servers_count, mrr_cents: r.mrr_cents, currency: r.currency, tags: r.tags ?? [], notes_count: r.notes_count,
  suspend_reason: r.suspend_reason, closed_at: r.closed_at, purge_after: r.purge_after, is_demo: r.is_demo,
});

// ---------------------------------------------------------------- plans and subscriptions
export const planView = (p: any) => ({
  id: p.id, code: p.code, name: p.name, base_cents: p.base_cents, included_servers: p.included_servers, extra_server_cents: p.extra_server_cents,
  currency: p.currency, interval: p.interval, active: p.active, edition: p.edition,
});

export const SUBSCRIPTION_SQL = `
  SELECT s.*, row_to_json(p.*) AS plan_json, c.id AS c_id, c.email AS c_email, c.name AS c_name, c.company AS c_company
  FROM subscriptions s JOIN plans p ON p.id=s.plan_id JOIN customers c ON c.id=s.customer_id`;

export const subscriptionView = (s: any) => ({
  id: s.id, customer_id: s.customer_id, customer: customerRef(s), plan: planView(s.plan_json), status: s.status, servers_billed: s.servers_billed,
  amount_cents: s.amount_cents, currency: s.currency, current_period_start: s.current_period_start, current_period_end: s.current_period_end,
  cancel_at_period_end: s.cancel_at_period_end, canceled_at: s.canceled_at, provider: s.provider, provider_ref: s.provider_ref,
});

// ---------------------------------------------------------------- invoices and payments
export const INVOICE_SQL = `
  SELECT i.*, c.id AS c_id, c.email AS c_email, c.name AS c_name, c.company AS c_company,
    COALESCE((SELECT json_agg(json_build_object('label', l.label, 'quantity', l.quantity, 'unit_cents', l.unit_cents, 'total_cents', l.total_cents) ORDER BY l.position)
      FROM invoice_lines l WHERE l.invoice_id=i.id), '[]'::json) AS lines
  FROM invoices i JOIN customers c ON c.id=i.customer_id`;

export const invoiceView = (i: any) => ({
  id: i.id, number: i.number, customer: customerRef(i), subscription_id: i.subscription_id, status: i.status, total_cents: i.total_cents, currency: i.currency,
  issued_at: i.issued_at, due_at: i.due_at, paid_at: i.paid_at, period_start: i.period_start, period_end: i.period_end, attempts: i.attempts, next_attempt_at: i.next_attempt_at,
  lines: typeof i.lines === 'string' ? JSON.parse(i.lines) : i.lines, pdf_url: `/api/invoices/${i.id}/pdf`, is_demo: i.is_demo,
});

export const PAYMENT_SQL = `SELECT p.*, c.id AS c_id, c.email AS c_email, c.name AS c_name, c.company AS c_company FROM payments p JOIN customers c ON c.id=p.customer_id`;

export const paymentView = (p: any) => ({
  id: p.id, customer: customerRef(p), invoice_id: p.invoice_id, amount_cents: p.amount_cents, refunded_cents: p.refunded_cents, currency: p.currency,
  provider: p.provider, provider_ref: p.provider_ref, method: p.method, status: p.status, created_at: p.created_at, failure_reason: p.failure_reason, is_demo: p.is_demo,
});

// ---------------------------------------------------------------- servers and panels
export const SERVER_SQL = `SELECT s.*, c.id AS c_id, c.email AS c_email, c.name AS c_name, c.company AS c_company FROM servers s JOIN customers c ON c.id=s.customer_id`;
export const serverView = (s: any) => ({
  id: s.id, customer: customerRef(s), panel_id: s.panel_id, name: s.name, ip: s.ip, region: s.region, status: s.status, agent_version: s.agent_version,
  panel_version: s.panel_version, sites_count: s.sites_count, cpu_pct: s.cpu_pct, mem_pct: s.mem_pct, disk_pct: s.disk_pct, last_seen_at: s.last_seen_at,
  removed_at: s.removed_at, is_demo: s.is_demo,
});

export const PANEL_SQL = `SELECT p.*, c.id AS c_id, c.email AS c_email, c.name AS c_name, c.company AS c_company,
  (SELECT count(*)::int FROM servers s WHERE s.panel_id=p.id AND s.removed_at IS NULL) AS servers_count
  FROM panels p JOIN customers c ON c.id=p.customer_id`;
export const panelView = (p: any) => ({
  id: p.id, customer: customerRef(p), url: p.url, version: p.version, target_version: p.target_version, status: p.status, region: p.region,
  read_only: p.read_only, last_seen_at: p.last_seen_at, created_at: p.created_at, servers_count: p.servers_count, token_set: !!p.token_hash, is_demo: p.is_demo,
});

// ---------------------------------------------------------------- licences
export const licenceView = (l: any) => ({
  id: l.id, licence_id: l.licence_id, licensee: l.licensee, customer_id: l.customer_id, edition: l.edition, max_servers: l.max_servers, features: l.features ?? [],
  issued_at: l.issued_at, expires_at: l.expires_at, status: l.status, servers_reported: l.servers_reported, kid: l.kid, has_file: !!l.signed_file,
  revoked_at: l.revoked_at, revoke_reason: l.revoke_reason, created_at: l.created_at, is_demo: l.is_demo,
});

export async function count(q: Queryable, sql: string, params: unknown[]): Promise<number> {
  return Number((await q.query(`SELECT count(*)::int AS n FROM (${sql}) t`, params)).rows[0].n);
}
