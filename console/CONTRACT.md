# Console super-admin Navirack Cloud — contrat d'API (v1.1)

Shared contract between `console/api` (Fastify + PostgreSQL) and `console/web` (React). Both sides must follow it
exactly; any change goes into this file first. v1.1 = v1 plus the shapes and routes the implementation fixed
(see "Changes since v1" at the end).

## Conventions
- Base path `/api`. JSON in and out. Dates ISO 8601 UTC. Money in **integer cents** with a `currency` field
  (`USD` by default, `XOF` for mobile money, `EUR` accepted). XOF has no minor unit: cents are still used
  (`600000` = 6 000 F CFA).
- Auth: session cookie `gsmc_session` (HttpOnly, Secure, SameSite=Strict), plus header `X-CSRF` echoing the
  `csrf` value on every non-GET request made with a session. The `csrf` value **changes whenever the session is
  rotated** (every sign-in step, enrolment): always use the `csrf` of the last auth response or of `/api/auth/me`.
  No CSRF on `/api/auth/login/start`, `/api/auth/login/verify`, `/api/webhooks/*`, `/api/ingest/*`.
- Errors: `{ "error": "<message en français>", "code": "<snake_case>", "details"?: [...] }` with HTTP
  400/401/403/404/409/422/429 (503 only for webhooks). Validation errors: 422 `validation_failed`,
  `details: [{path, message}]`. Codes used by the UI: `unauthenticated`, `mfa_required`, `mfa_enrolment_required`,
  `csrf_failed`, `forbidden`, `rate_limited`, `not_found`, `validation_failed`, plus the route-specific codes below.
- Lists: `?q=&status=&page=1&per_page=25&sort=field&order=asc|desc` → `{ "items": [...], "total": n, "page": 1, "per_page": 25 }`
  (`per_page` ≤ 200). Unknown `sort` values fall back to the default order.
- Roles of console staff: `owner` (everything), `admin` (everything but staff management and destructive billing),
  `support` (read, notes, impersonation with reason), `finance` (read, billing actions), `readonly`.
  Per-route roles: see "Roles per route". Refusal: 403 `forbidden`.
- Every write is recorded in the audit log (`actor`, `action`, `target`, `ip`, `details`); secret-looking fields are
  never stored.
- Objects may carry `is_demo: bool` (demo seed data).

## Auth (staff)
`Me` = `{ staff: {id, email, name, role, mfa: {totp: bool, passkeys: n}}, csrf, stage: "mfa"|"enrol"|"full" }`
- `mfa`: first factor done, second factor pending (only the sign-in routes below work).
- `enrol`: first factor done, the member has no second factor yet: only `/auth/me`, `/auth/logout`,
  `/auth/totp/setup|enable`, `/auth/passkeys` (GET) and `/auth/passkeys/register/*` work. Enrolling one factor
  rotates to a `full` session.
- Every other route answers 401 `mfa_required` / `mfa_enrolment_required` until `stage` is `full`.

| Method | Path | Body → result |
|---|---|---|
| POST | /api/auth/login/start | `{email}` → 204 (6-digit code by e-mail, valid 10 min, same reply whether or not the account exists; 429 `rate_limited`: 1 per minute and 10 per hour per address, 10 per 15 min per IP) |
| POST | /api/auth/login/verify | `{email, code}` → `{ mfa: "totp"\|"passkey"\|null, methods: ("totp"\|"passkey")[], enrol_required: bool, csrf }` and a pre-session cookie (stage `mfa`, or `enrol` when `methods` is empty; 10 min). 401 `invalid_code` (5 attempts per code). **Never a full session**: the second factor is mandatory |
| POST | /api/auth/login/totp | `{code}` (stage `mfa`) → `Me` (full session, new cookie). 401 `invalid_second_factor`; 5 failures → 401 `mfa_locked` and the pre-session is deleted |
| POST | /api/auth/passkey/options | stage `mfa`: options for the member's passkeys (422 if none); without session: discoverable (passwordless) options |
| POST | /api/auth/passkey/verify | `{response}` (WebAuthn JSON) → `Me`. With a stage `mfa` session: second factor; without: passwordless (user verification required) |
| GET | /api/auth/me | `Me` (any stage) |
| POST | /api/auth/logout | 204 |
| POST | /api/auth/totp/setup | (stage enrol/full) → `{secret, otpauth_url}`; 409 if TOTP already active |
| POST | /api/auth/totp/enable | `{code}` → `Me` (rotated session; stage becomes `full`); 422 `invalid_second_factor` |
| POST | /api/auth/totp/disable | `{code}` (full) → `{ok: true}`; 422 `last_factor` without a passkey |
| GET | /api/auth/passkeys | (stage enrol/full) → `[{id, name, device_type, backed_up, created_at, last_used_at}]` |
| POST | /api/auth/passkeys/register/options | (stage enrol/full) → WebAuthn creation options |
| POST | /api/auth/passkeys/register/verify | `{name?, response}` → `{passkey}`; at enrolment `{passkey, ...Me}` (rotated, full) |
| DELETE | /api/auth/passkeys/:id | 204; 422 `last_factor` if it is the last factor |

## Dashboard
GET /api/dashboard →
```
{ mrr_cents, currency,                       // MRR in settings.default_currency only
  mrr: [{currency, cents}],                  // MRR per currency (no conversion between currencies)
  customers: {total, active, trialing, past_due, suspended, closed},   // total excludes closed
  servers: {total, online, offline},         // offline: offline/error, or no heartbeat for 10 min
  signups_30d: [{date: "YYYY-MM-DD", count}],               // 30 entries
  revenue_30d: [{date: "YYYY-MM-DD", currency, cents}],     // 30 entries per currency seen (default currency always present); net of refunds
  churn_rate_30d,                            // 0..1, subscriptions canceled in 30 days / (active + canceled)
  failed_payments_7d, open_alerts }
```

## Customers (cloud users)
Customer = `{ id, email, name, company, country, phone, status: "trialing"|"active"|"past_due"|"suspended"|"closed",
created_at, last_login_at, mfa_enabled, plan: {code, name}|null, servers_count, mrr_cents, currency, tags: [], notes_count,
suspend_reason, closed_at, purge_after, is_demo }` (`currency` = currency of the current subscription, USD without one)

Customer detail = Customer + `{ subscription: Subscription|null, servers: Server[], invoices: Invoice[] (last 10),
payments: Payment[] (last 10), notes: Note[], events: Event[] (last 50), panels: Panel[],
credit_balance_cents (in the customer's currency), credit_balance: [{currency, cents}] }`
- Note = `{ id, body, author: {id|null, name}, created_at }`
- Event = `{ id, type, message, details, visible_to_customer, created_at }` (types: `suspended`, `unsuspended`,
  `closed`, `impersonation`, `impersonation.used`, `credit`, `invoice.issued`, `invoice.paid`, `invoice.void`,
  `invoice.reminder`, `payment.failed`, `payment.refund`, `subscription.plan_changed`, `subscription.cancel`,
  `subscription.canceled`, `subscription.resume`)

| Method | Path | |
|---|---|---|
| GET | /api/customers | list; filters `q` (email, name, company), `status`, `plan` (code), `country`, `tag`, `currency`; sort `created_at`, `email`, `name`, `status`, `servers_count`, `last_login_at`, `country`, `mrr_cents` (**only with `currency`**, else 422 `currency_required`) |
| GET | /api/customers/:id | customer detail |
| PATCH | /api/customers/:id | `{name?, company?, country?, phone?, tags?}` (strict) → Customer |
| POST | /api/customers/:id/suspend | `{reason}` → Customer — panel switches to read-only; **sites keep running**. 409 `already_suspended`, `customer_closed` |
| POST | /api/customers/:id/unsuspend | → Customer (status back to active / past_due / trialing). 409 `not_suspended` |
| POST | /api/customers/:id/close | `{reason, purge_after_days (default 30), confirm}` — `confirm` must equal the customer's e-mail (422 `confirmation_mismatch`); cancels the subscription → Customer |
| POST | /api/customers/:id/impersonate | `{reason}` → `{ url, expires_at }` one-time link (60 s) to `<panel url>/console-sso?token=…`; audited and shown to the customer. 409 `no_panel` |
| POST | /api/customers/:id/notes | `{body}` → 201 Note |
| DELETE | /api/customers/:id/notes/:noteId | 204 (support: own notes only) |
| POST | /api/customers/:id/credit | `{amount_cents > 0, currency, reason}` → 201 `{id, amount_cents, currency, reason, created_at, balance_cents}`. The balance is applied to the next invoices in that currency |

## Plans & subscriptions
Plan = `{ id, code, name, base_cents, included_servers, extra_server_cents, currency, interval: "month"|"year", active, edition: "cloud"|"hosting" }`
Seed: `cloud-standard` = 1000 cents, 3 servers included, 199 cents per extra server, USD, monthly.
Amount of a period = `base_cents + max(0, servers - included_servers) × extra_server_cents`.

Subscription = `{ id, customer_id, customer: {id, email, name, company}, plan: Plan, status: "trialing"|"active"|"past_due"|"canceled",
servers_billed, amount_cents, currency, current_period_start, current_period_end, cancel_at_period_end, canceled_at,
provider: "polar"|"paddle"|"paystack"|"cinetpay"|"manual" ("fake" in development), provider_ref }`

| Method | Path | |
|---|---|---|
| GET | /api/plans | Plan[] |
| POST | /api/plans | Plan body (`code` unique: 409) → 201 Plan |
| PATCH | /api/plans/:id | any field but `code`; currency/interval of a plan in use: 409 `plan_in_use` |
| GET | /api/subscriptions | list; filters `q` (customer), `status`, `customer_id`, `plan` (code), `provider`; sort `created_at`, `amount_cents`, `current_period_end`, `status` |
| POST | /api/subscriptions/:id/change-plan | `{plan_id, prorate: bool (default true), preview?: bool}` (or `?preview=1`) → `{ subscription, proration: {preview, credit_cents, charge_cents, net_cents, invoice_id\|null, credit_id\|null, new_amount_cents, currency, servers, period_start, period_end} }`. `preview` computes exactly the same numbers and changes nothing. net > 0 → proration invoice; net < 0 → credit. 409 `same_plan`, `subscription_canceled`; 422 `currency_mismatch`, `plan_inactive` |
| POST | /api/subscriptions/:id/cancel | `{at_period_end: bool (default true), reason}` → Subscription |
| POST | /api/subscriptions/:id/resume | → Subscription (undoes a scheduled cancellation; a canceled subscription whose period ended restarts now with an invoice) |

## Billing
Invoice = `{ id, number, customer: {id, email, name, company}, subscription_id, status: "draft"|"open"|"paid"|"void"|"uncollectible",
total_cents, currency, issued_at, due_at, paid_at, period_start, period_end, attempts, next_attempt_at,
lines: [{label, quantity, unit_cents, total_cents}], pdf_url }` — number `<prefix>-<year>-<00001>`.
Payment = `{ id, customer: {id, email, name, company}, invoice_id, amount_cents, refunded_cents, currency, provider, provider_ref,
method: "card"|"mobile_money"|"bank"|"manual", status: "succeeded"|"failed"|"refunded"|"pending", created_at, failure_reason }`
(`refunded` = fully refunded; partial refunds keep `succeeded` with `refunded_cents` > 0)

| Method | Path | |
|---|---|---|
| GET | /api/invoices | list; filters `q` (number, customer), `status`, `customer_id`, `currency`, `from`, `to` (issue date) |
| GET | /api/invoices/:id · /api/invoices/:id/pdf | `application/pdf` |
| POST | /api/invoices/:id/void | `{reason?}` → Invoice (credits applied to it return to the balance); paid → 409 `invalid_status` |
| POST | /api/invoices/:id/mark-paid | `{method, reference}` → Invoice (records a `manual` payment; lifts a dunning suspension) |
| POST | /api/invoices/:id/checkout | `{provider}` → `{url, provider, provider_ref}` payment link; 422 `provider_disabled`, `currency_unsupported`, `provider_error` |
| GET | /api/payments | list; filters `q`, `status`, `customer_id`, `invoice_id`, `provider`, `method`, `currency` |
| POST | /api/payments/:id/refund | `{amount_cents, reason}` → `{ payment, refund: {id, amount_cents, provider_ref, status: "succeeded"\|"pending"\|"manual"}, notice\|null }`; 422 `amount_too_high`; CinetPay has no refund API: `manual` + notice |
| POST | /api/webhooks/:provider | provider webhooks (`polar`, `paddle`, `paystack`, `cinetpay`; `fake` in dev) — signature verified on the raw body (401 `invalid_signature`), idempotent by provider event id → `{ok: true, duplicate: bool}`; 404 if the provider is not configured. GET answers `{ok: true}` (CinetPay check) |

Billing engine (background, hourly, idempotent): at period end the next period is invoiced in advance with the
active servers, credits applied; collection at issue then on `dunning.retry_days` (days after issue); panel
read-only `dunning.suspend_after_days` days after the due date; payment lifts it.

## Servers & panels (customers' managed panels)
Server = `{ id, customer: {id, email, name, company}, panel_id, name, ip, region, status: "online"|"offline"|"provisioning"|"error",
agent_version, panel_version, sites_count, cpu_pct, mem_pct, disk_pct, last_seen_at, removed_at }`
Panel = `{ id, customer: {id, email, name, company}, url, version, target_version, status: "provisioning"|"running"|"upgrading"|"restarting"|"offline"|"error",
region, read_only, last_seen_at, created_at, servers_count, token_set }`

| Method | Path | |
|---|---|---|
| GET | /api/servers | list; filters `q` (name, ip, customer), `status`, `customer_id`, `panel_id`, `region`, `include_removed=1` |
| GET | /api/servers/:id | Server |
| GET | /api/panels | list; filters `q`, `status`, `customer_id`, `region`, `version` |
| GET | /api/panels/:id | Panel + `servers: Server[]`, `commands: [{id, kind, payload, created_at, delivered_at}]` |
| POST | /api/panels | `{customer_id, url, region?}` → 201 `{panel, token}` — the ingestion token is shown **once** |
| POST | /api/panels/:id/token | → `{token}` (rotation; the old token stops working) |
| POST | /api/panels/:id/upgrade | `{version: "x.y.z"}` → Panel (status `upgrading`; staged: panel first, then its agents); 409 `same_version`, `upgrade_running` |
| POST | /api/panels/:id/restart | → Panel (status `restarting`) |

### Ingestion (called by each customer panel)
Auth: `Authorization: Bearer gsmp_<panel id>_<secret>` (401 `invalid_panel_token`). No session, no CSRF.
| Method | Path | |
|---|---|---|
| POST | /api/ingest/heartbeat | `{ panel_version, status?: "running"\|"error", customer?: {last_login_at?, mfa_enabled?}, licence?: {id, servers_used}, servers: [{id, name, ip?, region?, status, agent_version?, sites_count?, cpu_pct?, mem_pct?, disk_pct?}] }` → `{ read_only, commands: [{id, kind: "upgrade"\|"restart"\|"read_only", payload, created_at}], server_time }`. Servers missing from the list are marked removed (no longer billed). Commands are delivered once. Expected every minute |
| POST | /api/ingest/impersonation/redeem | `{token}` → `{customer_id, customer_email, staff: {name, email}, reason, read_only}`; 401 `invalid_link` (bad MAC or another panel), 409 `link_used` / `link_expired` |

## Hosting-provider licences (Hébergeurs edition)
Licence = `{ id, licence_id, licensee, customer_id|null, edition: "hosting", max_servers, features: [], issued_at, expires_at,
status: "pending"|"active"|"expired"|"revoked", servers_reported|null, kid, has_file, revoked_at, revoke_reason, created_at }`
(`pending` = request created, signed file not yet uploaded; `issued_at` null until then)

LicenceRequest = `{ format: "gsm-licence-request-1", payload: {v: 1, id, licensee, edition, max_servers, features, issued_at, expires_at}, note, sign_command }`
(`payload` is exactly what gsm-pro's `gsm-licence.mjs sign` signs; `sign_command` is the command line to run offline)

| Method | Path | |
|---|---|---|
| GET | /api/licences | list; filters `q` (licensee, id), `status`, `customer_id` |
| GET | /api/licences/:id | Licence + `request: LicenceRequest` |
| POST | /api/licences | `{licensee, customer_id?, max_servers, features (default resellers, white-label, provisioning), months}` → 201 Licence + `request` |
| GET | /api/licences/:id/request | the request as a JSON file (attachment) |
| POST | /api/licences/:id/signed | `{licence_file}` → Licence (verified with Ed25519 against `LICENCE_PUBLIC_KEYS` and compared with the request); 422 `licence_invalid` / `licence_mismatch`, 409 `invalid_status` |
| GET | /api/licences/:id/file | signed licence download; 409 `licence_revoked` |
| POST | /api/licences/:id/revoke | `{reason}` → Licence |

## Staff, audit, settings, alerts
Staff = `{ id, email, name, role, disabled, last_login_at, invited: bool (never signed in), created_at, mfa: {totp, passkeys} }`
AuditEntry = `{ id, at, actor_id|null, actor (e-mail, or "system:<job>"), action, target, ip, details }`
Alert = `{ id, level: "info"|"warning"|"critical", kind: "payment_failed"|"server_offline"|"licence_expiry"|"licence_overuse", message, target, created_at, resolved_at }`
(`target`: `invoice:<id>`, `payment:<id>` (incomplete payment), `server:<id>`, `licence:<id>`)

| Method | Path | |
|---|---|---|
| GET | /api/staff | Staff[] |
| POST | /api/staff | `{email, name, role}` → 201 Staff; invitation e-mail; 409 duplicate |
| PATCH | /api/staff/:id | `{name?, role?, disabled?}` → Staff; a role change or disabling ends the member's sessions; 422 `self_change`, `last_owner` |
| DELETE | /api/staff/:id | 204; 422 `self_change`, `last_owner` |
| GET | /api/audit | list (`per_page` default 50) of AuditEntry; filters `actor` (staff id or e-mail fragment), `action` (exact, or prefix ending with `.` e.g. `customer.`), `target`, `from`, `to`, `q` |
| GET | /api/settings | `{ company: {name, address, tax_id}, invoice_prefix, default_currency, providers: {polar\|paddle\|paystack\|cinetpay: {enabled, configured}}, trial_days, dunning: {retry_days: [1,3,7], suspend_after_days: 14} }` — `configured` = environment variables present; secrets are never returned |
| PUT | /api/settings | partial object, deep-merged (arrays replaced); `configured` ignored → settings; 422 `provider_not_configured` |
| GET | /api/alerts | `?status=open\|resolved\|all (default all)&kind=` → Alert[] (open first, at most 500) |
| POST | /api/alerts/:id/resolve | → Alert; 409 `already_resolved` |
| GET | /api/health | `{ok, version, db, schema}` (no auth) |

## Customer portal (self-service)
Pages `/signup`, `/login` and `/app/*` serve the customer portal (`portal.html`); on `PORTAL_HOST` every page is the portal.
Auth: cookie `nvc_session` (HttpOnly, SameSite=Lax, 14 days) and header `X-CSRF` echoing the `csrf` of the last
`/api/portal/me` or `login/verify` answer. Staff sessions never open a portal route and portal sessions never open a staff
route. No CSRF on `signup`, `login/start`, `login/verify`.

PortalMe = `{ customer: {id, email, name, company, country, phone, status, created_at, suspend_reason},
subscription: {id, status, plan: Plan, servers_billed, amount_cents, currency, current_period_start, current_period_end,
cancel_at_period_end, next_amount_cents}|null, servers_count, open_invoices: {count, cents, currency}, csrf }`

| Method | Path | |
|---|---|---|
| GET | /api/portal/plans | `{plans: Plan[] (active, cloud), trial_days, site_url}` (no auth) |
| POST | /api/portal/signup | `{email, name, company?, country?, phone?, accept_terms: true}` → 202. New address: customer (`trialing`), trial subscription on the cloud plan (`trial_days`), welcome mail with a sign-in code. Existing address: an ordinary sign-in code, same answer. 429 after 5 sign-ups per IP and hour |
| POST | /api/portal/login/start | `{email}` → 204 (code by e-mail, same limits as the staff code; closed accounts get nothing) |
| POST | /api/portal/login/verify | `{email, code}` → PortalMe and the session cookie; 401 `invalid_code` |
| GET | /api/portal/me · POST /api/portal/logout | PortalMe · 204 |
| PATCH | /api/portal/profile | `{name?, company?, country?, phone?}` (strict) → PortalMe |
| GET | /api/portal/servers | `{panels: [{id, label, url, version, status, region, read_only, last_seen_at, created_at, servers_count}], servers: Server[] (without customer)}`. Query: `q` (name or IP), `status`, `panel_id`, `sort` (name, status, cpu_pct, mem_pct, disk_pct, sites_count, last_seen_at), `order` (asc, desc). Also `summary: {total, online, offline, provisioning, error, sites, hot}` over the whole fleet (hot = above 90 % CPU, memory or disk) |
| GET | /api/portal/servers/:id | `{server, panel, history: [{at, status, cpu_pct, mem_pct, disk_pct}] (last 24 h, one sample per 5 min at most), billing: {included, monthly_cents, currency}}`; 404 for a server of another customer or removed |
| POST | /api/portal/panels | `{label, url?}` → 201 `{panel, token, install_command, console_url}` (token shown once); 409 `panel_limit` (20), `account_suspended` |
| POST | /api/portal/panels/:id/token | → `{token, install_command, console_url}` (rotation) |
| DELETE | /api/portal/panels/:id | 204 while the installation never connected; 409 `panel_connected` afterwards |
| GET | /api/portal/invoices · /api/portal/invoices/:id/pdf | own invoices (not drafts), at most 100 · PDF |
| GET | /api/portal/invoices/:id/providers | `{providers: [...]}` enabled, configured and accepting the currency |
| POST | /api/portal/invoices/:id/pay | `{provider}` → `{url, provider}` checkout link; 409 `invalid_status`, 422 `provider_disabled` |

The heartbeat also accepts `panel_url` (public address of the panel), which fills the portal's installation address.

## Roles per route
Reads (all GET routes except those below): every role. Writes:
| Action | Roles |
|---|---|
| customer PATCH, suspend, unsuspend, close | owner, admin |
| impersonate, notes | owner, admin, support |
| credit, invoice void / mark-paid / checkout, refund, immediate cancel (`at_period_end: false`) | owner, finance |
| change-plan, cancel at period end, resume | owner, admin, finance |
| plans POST/PATCH, panels POST / token / upgrade / restart, licences POST / signed / revoke, GET licence request and file | owner, admin |
| staff (all, GET included) | owner |
| GET /api/audit | owner, admin |
| GET /api/settings | owner, admin, finance |
| PUT /api/settings | owner, admin |
| resolve alert | owner, admin, support, finance |

## Changes since v1
- Auth: `stage` in `/auth/me`; `methods`, `enrol_required`, `csrf` in `login/verify`; no full session without a
  second factor (v1 said "or a full session if no second factor", which contradicted the mandatory 2FA); `csrf`
  rotates with the session; `GET /api/auth/passkeys`; `totp/setup` returns `{secret, otpauth_url}`.
- Dashboard: `mrr` per currency, `revenue_30d` entries carry `currency`, `customers.closed`.
- Customers: Note/Event shapes, `credit_balance_cents`, `currency` filter, MRR sort only within a currency.
- Subscriptions: `customer` object, `canceled_at`; change-plan returns `{subscription, proration}` and has `preview`.
- Invoices: `void {reason?}`, `checkout`, `attempts`/`next_attempt_at`/`period_*`; payments `refunded_cents`; refund result.
- Licences: status `pending`, `kid`, `has_file`, `revoked_at`, `request`, `GET /licences/:id/request`.
- Panels: `POST /api/panels`, `POST /api/panels/:id/token`, status values, `/api/ingest/*`.
- Alerts: fixed `kind` values; staff `invited`.
