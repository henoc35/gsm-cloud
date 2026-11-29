/**
 * In-memory mock of the console API (CONTRACT.md), served by the Vite dev server in `--mode mock` only.
 * Lets the UI run and be screenshotted without console/api. Never bundled into the production build.
 *
 * Sign-in: any staff e-mail below → code 123456 (any 6 digits) → TOTP 123456 (any 6 digits).
 * nouveau@gsmcloud.test has no second factor yet (forced enrolment screen).
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';

// ---------- deterministic data ----------
let seed = 42;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
const NOW = Date.now();
const DAY = 86400_000;
const iso = (t: number) => new Date(t).toISOString();
const daysAgo = (d: number) => iso(NOW - d * DAY - int(0, 80000) * 1000);

const STAFF = [
  { id: 1, email: 'awa.kone@gsmcloud.test', name: 'Awa Koné', role: 'owner', mfa: { totp: true, passkeys: 1 }, last_login_at: daysAgo(0) },
  { id: 2, email: 'koffi@gsmcloud.test', name: 'Koffi Yao', role: 'admin', mfa: { totp: true, passkeys: 0 }, last_login_at: daysAgo(1) },
  { id: 3, email: 'support@gsmcloud.test', name: 'Mariam Traoré', role: 'support', mfa: { totp: true, passkeys: 0 }, last_login_at: daysAgo(0) },
  { id: 4, email: 'finance@gsmcloud.test', name: 'Jean Bamba', role: 'finance', mfa: { totp: false, passkeys: 1 }, last_login_at: daysAgo(3) },
  { id: 5, email: 'nouveau@gsmcloud.test', name: 'Nouvel Arrivant', role: 'readonly', mfa: { totp: false, passkeys: 0 }, last_login_at: null as string | null },
];

const PLANS = [
  { id: 1, code: 'cloud-standard', name: 'Cloud Standard', base_cents: 1000, included_servers: 3, extra_server_cents: 199, currency: 'USD', interval: 'month', active: true, edition: 'cloud' },
  { id: 2, code: 'cloud-pro', name: 'Cloud Pro', base_cents: 2900, included_servers: 10, extra_server_cents: 149, currency: 'USD', interval: 'month', active: true, edition: 'cloud' },
  { id: 3, code: 'cloud-standard-xof', name: 'Cloud Standard (F CFA)', base_cents: 650000, included_servers: 3, extra_server_cents: 120000, currency: 'XOF', interval: 'month', active: true, edition: 'cloud' },
  { id: 4, code: 'hebergeurs', name: 'Hébergeurs', base_cents: 9900, included_servers: 5, extra_server_cents: 900, currency: 'USD', interval: 'month', active: true, edition: 'hebergeurs' },
];

const FIRST = ['Aminata', 'Yao', 'Fatou', 'Ibrahim', 'Adjoua', 'Moussa', 'Christelle', 'Serge', 'Nadia', 'Kouadio', 'Mariame', 'Olivier', 'Aïcha', 'Paul', 'Grâce', 'Salif'];
const LAST = ['Diallo', 'Kouassi', 'Ouattara', 'Coulibaly', 'N’Guessan', 'Touré', 'Konan', 'Sanogo', 'Diabaté', 'Mensah', 'Ndiaye', 'Fofana'];
const COMP = ['Agence Lagune', 'Baobab Digital', 'Studio Akwaba', 'Plateau Web', 'Cocody Média', 'Sahel Tech', 'Dakar Pixel', 'Ebène Conseil', 'Kente Commerce', 'Yamou Hosting', 'Abidjan Shop', 'Bassam Voyages'];
const COUNTRIES = ['CI', 'CI', 'CI', 'SN', 'BF', 'ML', 'BJ', 'TG', 'CM', 'FR', 'GH', 'NG'];
const TAGS = ['agence', 'revendeur', 'vip', 'e-commerce', 'ong', 'migration-cpanel', 'woo'];
const REGIONS = ['eu-west', 'eu-central', 'af-west', 'af-south'];
const STATUSES = ['active', 'active', 'active', 'active', 'active', 'trialing', 'trialing', 'past_due', 'suspended', 'closed'];

const customers: any[] = [];
const subscriptions: any[] = [];
const invoices: any[] = [];
const payments: any[] = [];
const servers: any[] = [];
const panels: any[] = [];
const notes: Record<string, any[]> = {};
const events: Record<string, any[]> = {};
let invNo = 1;

for (let i = 1; i <= 137; i++) {
  const first = pick(FIRST), last = pick(LAST);
  const company = rnd() < 0.7 ? `${pick(COMP)}${rnd() < 0.5 ? '' : ' ' + last}` : null;
  const status = i === 1 ? 'active' : pick(STATUSES);
  const xof = rnd() < 0.25;
  const plan = status === 'closed' ? null : xof ? PLANS[2] : rnd() < 0.2 ? PLANS[1] : PLANS[0];
  const nServers = status === 'closed' ? 0 : int(1, plan === PLANS[1] ? 14 : 6);
  const amount = plan ? plan.base_cents + Math.max(0, nServers - plan.included_servers) * plan.extra_server_cents : 0;
  const created = NOW - int(2, 420) * DAY;
  const id = `cus_${String(1000 + i)}`;
  const c = {
    id, email: `${first}.${last}`.toLowerCase().normalize('NFD').replace(/[^a-z.]/g, '') + `${i}@exemple.ci`, name: `${first} ${last}`, company,
    country: pick(COUNTRIES), phone: rnd() < 0.6 ? `+225 07 ${int(10, 99)} ${int(10, 99)} ${int(10, 99)} ${int(10, 99)}` : null,
    status, created_at: iso(created), last_login_at: rnd() < 0.9 ? daysAgo(int(0, 30)) : null, mfa_enabled: rnd() < 0.45,
    plan: plan ? { code: plan.code, name: plan.name } : null, servers_count: nServers, mrr_cents: status === 'trialing' || status === 'closed' ? 0 : amount,
    currency: plan?.currency ?? 'USD', tags: rnd() < 0.5 ? [pick(TAGS)] : rnd() < 0.3 ? [pick(TAGS), pick(TAGS)].filter((t, k, a) => a.indexOf(t) === k) : [], notes_count: 0,
    credit: rnd() < 0.15 ? int(1, 20) * 100 : 0, suspend_reason: null as string | null, closed_at: null as string | null, purge_after: null as string | null, is_demo: true,
  };
  customers.push(c);
  const ref = { id, email: c.email, name: c.name };
  if (plan) {
    const start = NOW - int(0, 29) * DAY;
    subscriptions.push({
      id: `sub_${1000 + i}`, customer_id: id, customer: ref, plan, status: status === 'suspended' ? 'past_due' : status === 'closed' ? 'canceled' : status, canceled_at: null, servers_billed: nServers, amount_cents: amount, currency: plan.currency,
      current_period_start: iso(start), current_period_end: iso(start + 30 * DAY), cancel_at_period_end: rnd() < 0.06,
      provider: plan.currency === 'XOF' ? pick(['cinetpay', 'paystack']) : pick(['polar', 'paddle', 'polar']), provider_ref: `ref_${Math.floor(rnd() * 1e9).toString(36)}`,
    });
    const months = Math.min(6, Math.floor((NOW - created) / (30 * DAY)));
    for (let m = months; m >= 0; m--) {
      const issued = NOW - m * 30 * DAY - int(0, 5) * DAY;
      const failed = (status === 'past_due' || status === 'suspended') && m === 0;
      const st = m === 0 && status === 'trialing' ? 'draft' : failed ? 'open' : 'paid';
      const inv = {
        id: `in_${invNo}`, number: `GSMC-2026-${String(invNo).padStart(5, '0')}`, customer: ref, status: st, total_cents: amount, currency: plan.currency,
        issued_at: iso(issued), due_at: iso(issued + 7 * DAY), paid_at: st === 'paid' ? iso(issued + int(0, 3) * DAY) : null,
        lines: [
          { label: `${plan.name} — ${plan.included_servers} serveurs inclus`, quantity: 1, unit_cents: plan.base_cents, total_cents: plan.base_cents },
          ...(nServers > plan.included_servers ? [{ label: 'Serveur supplémentaire', quantity: nServers - plan.included_servers, unit_cents: plan.extra_server_cents, total_cents: (nServers - plan.included_servers) * plan.extra_server_cents }] : []),
        ],
        pdf_url: null,
      };
      invNo++;
      invoices.push(inv);
      if (st !== 'draft') {
        const sub = subscriptions.at(-1);
        payments.push({
          id: `pay_${payments.length + 1}`, customer: ref, invoice_id: inv.id, amount_cents: amount, currency: plan.currency, provider: sub.provider, provider_ref: `tx_${Math.floor(rnd() * 1e10).toString(36)}`,
          method: plan.currency === 'XOF' ? 'mobile_money' : 'card', status: failed ? 'failed' : rnd() < 0.03 ? 'refunded' : 'succeeded', created_at: inv.paid_at ?? iso(issued + DAY),
          failure_reason: failed ? pick(['Solde insuffisant', 'Carte refusée par la banque', 'Transaction mobile money expirée']) : null,
        });
      }
    }
    panels.push({ id: `pnl_${1000 + i}`, customer: ref, url: `https://${(company ?? last).toLowerCase().normalize('NFD').replace(/[^a-z]/g, '')}.panel.gsmcloud.test`, version: pick(['1.8.2', '1.8.2', '1.9.0', '1.7.5']), target_version: null, status: status === 'closed' ? 'offline' : rnd() < 0.05 ? 'error' : 'running', region: pick(REGIONS), read_only: status === 'suspended', last_seen_at: iso(NOW - int(5, 90) * 1000), created_at: iso(created + DAY), servers_count: nServers, token_set: true });
  }
  for (let s = 0; s < nServers; s++) {
    const st = status === 'closed' ? 'offline' : rnd() < 0.06 ? 'offline' : rnd() < 0.03 ? 'provisioning' : 'online';
    servers.push({
      id: `srv_${servers.length + 1}`, customer: ref, name: `${pick(['web', 'app', 'shop', 'prod', 'db'])}-${int(1, 9)}`, ip: `${int(45, 212)}.${int(0, 255)}.${int(0, 255)}.${int(1, 254)}`,
      region: pick(REGIONS), status: st, agent_version: pick(['1.8.2', '1.9.0']), panel_version: pick(['1.8.2', '1.9.0']), sites_count: int(0, 24),
      cpu_pct: st === 'online' ? int(3, 97) : null, mem_pct: st === 'online' ? int(20, 94) : null, disk_pct: int(10, 96),
      last_seen_at: st === 'online' ? iso(NOW - int(5, 90) * 1000) : daysAgo(int(0, 3)),
    });
  }
  notes[id] = rnd() < 0.3 ? [{ id: 1, body: pick(['Client migré depuis cPanel, 14 sites WordPress.', 'Demande de facture en F CFA pour la comptabilité.', 'Contact technique : passer par WhatsApp.']), author: { id: 3, name: 'Mariam Traoré' }, created_at: daysAgo(int(1, 60)) }] : [];
  c.notes_count = notes[id].length;
  events[id] = [
    ...(status === 'suspended' ? [{ id: 4, type: 'suspended', message: 'Panneau en lecture seule : impayé', details: { reason: 'Impayé' }, visible_to_customer: true, created_at: daysAgo(2) }] : []),
    { id: 2, type: 'invoice.paid', message: 'Facture payée', details: {}, visible_to_customer: true, created_at: daysAgo(int(3, 20)) },
    { id: 1, type: 'invoice.issued', message: `Facture émise (${plan?.name ?? '—'})`, details: {}, visible_to_customer: true, created_at: daysAgo(int(21, 40)) },
  ];
}
// Make the first customer a rich example.
Object.assign(customers[0], { email: 'aminata.diallo@agence-lagune.ci', name: 'Aminata Diallo', company: 'Agence Lagune', country: 'CI', tags: ['agence', 'vip'] });

const licences: any[] = [
  { id: 1, licence_id: 'L-2026-03-11-a1b2c3', licensee: 'Yamou Hosting SARL', customer_id: 'cus_1010', edition: 'hebergeurs', max_servers: 10, features: ['resellers', 'white-label', 'provisioning'], issued_at: daysAgo(260), expires_at: iso(NOW + 105 * DAY), status: 'active', servers_reported: 7, has_file: true },
  { id: 2, licence_id: 'L-2026-06-02-9f8e7d', licensee: 'Sahel Cloud SA', customer_id: null, edition: 'hebergeurs', max_servers: 3, features: ['resellers', 'white-label'], issued_at: daysAgo(180), expires_at: iso(NOW + 12 * DAY), status: 'active', servers_reported: 4, has_file: true },
  { id: 3, licence_id: 'L-2025-10-20-44aa01', licensee: 'Ebène Hébergement', customer_id: null, edition: 'hebergeurs', max_servers: 5, features: ['resellers'], issued_at: daysAgo(400), expires_at: daysAgo(35), status: 'expired', servers_reported: 2, has_file: true },
  { id: 4, licence_id: 'L-2026-11-28-c0ffee', licensee: 'Plateau Datacenter', customer_id: 'cus_1022', edition: 'hebergeurs', max_servers: 20, features: ['resellers', 'white-label', 'provisioning'], issued_at: null, expires_at: iso(NOW + 365 * DAY), status: 'pending', servers_reported: null, has_file: false },
];
const alerts: any[] = [
  ...payments.filter((p) => p.status === 'failed').slice(0, 6).map((p, k) => ({ id: 100 + k, level: 'warning', kind: 'payment_failed', message: `Paiement de ${p.customer.company ?? p.customer.name} échoué : ${p.failure_reason}`, target: `invoice:${p.invoice_id}`, created_at: p.created_at, resolved_at: null })),
  ...servers.filter((s) => s.status === 'offline').slice(0, 5).map((s, k) => ({ id: 200 + k, level: 'critical', kind: 'server_offline', message: `Serveur ${s.name} (${s.ip}) injoignable`, target: `server:${s.id}`, created_at: s.last_seen_at, resolved_at: null })),
  { id: 300, level: 'warning', kind: 'licence_expiry', message: 'Licence de Sahel Cloud SA : expire dans 12 jours', target: 'licence:2', created_at: daysAgo(1), resolved_at: null },
  { id: 301, level: 'info', kind: 'licence_overuse', message: 'Sahel Cloud SA déclare 4 serveurs pour 3 autorisés', target: 'licence:2', created_at: daysAgo(2), resolved_at: null },
  { id: 302, level: 'critical', kind: 'server_offline', message: 'Serveur web-2 injoignable (résolu)', target: 'server:srv_9', created_at: daysAgo(6), resolved_at: daysAgo(5) },
];
const audit: any[] = Array.from({ length: 180 }, (_, k) => {
  const s = pick(STAFF.slice(0, 4)), c = pick(customers);
  const action = pick(['customer.suspend', 'customer.unsuspend', 'customer.impersonate', 'customer.note', 'invoice.mark_paid', 'payment.refund', 'panel.upgrade', 'settings.update', 'auth.login']);
  return { id: 5000 - k, actor_id: s.id, actor: s.email, action, target: action.startsWith('settings') || action.startsWith('auth') ? null : c.id, ip: `196.47.${int(0, 255)}.${int(1, 254)}`, details: action === 'customer.impersonate' ? { reason: 'Ticket #' + int(1000, 9999) } : action === 'panel.upgrade' ? { from: '1.8.2', to: '1.9.0' } : {}, at: iso(NOW - k * 3.7 * 3600_000) };
});
let settings = {
  company: { name: 'GSM Cloud SAS', address: 'Rue des Jardins, Cocody\nAbidjan, Côte d’Ivoire', tax_id: 'CI-ABJ-2026-B-12345' }, invoice_prefix: 'GSMC', default_currency: 'USD',
  providers: { polar: { enabled: true, configured: true }, paddle: { enabled: false, configured: false }, paystack: { enabled: true, configured: true }, cinetpay: { enabled: true, configured: true } }, trial_days: 14, dunning: { retry_days: [1, 3, 7], suspend_after_days: 14 },
};

/** Same shape as console/api's buildRequest (format gsm-licence-request-1). */
function requestFor(l: any) {
  const sh = (v: string) => `'${v.replace(/'/g, `'\\''`)}'`;
  return {
    format: 'gsm-licence-request-1',
    payload: { v: 1, id: l.licence_id, licensee: l.licensee, edition: 'hebergeurs', max_servers: l.max_servers, features: l.features, issued_at: iso(NOW), expires_at: l.expires_at },
    note: 'Demande NON signée. Signez-la hors ligne avec gsm-pro/tools/gsm-licence.mjs (la date d\'émission sera celle de la signature), puis déposez le fichier signé dans la console.',
    sign_command: `node tools/gsm-licence.mjs sign --key <kid>.private.pem --kid <kid> --licensee ${sh(l.licensee)} --max-servers ${l.max_servers} --expires ${l.expires_at} --features ${l.features.join(',')} --edition hebergeurs --id ${l.licence_id} --out licence-${l.licence_id}.json`,
  };
}

// ---------- sessions ----------
type Session = { staffId: number; stage: 'mfa' | 'enrol' | 'full'; csrf: string };
const sessions = new Map<string, Session>();
const pending = new Map<string, number>(); // email → staff id awaiting the e-mail code
const token = () => Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
const passkeys: Record<number, any[]> = { 1: [{ id: 'pk1', name: 'YubiKey bureau', created_at: daysAgo(90), last_used_at: daysAgo(2) }], 4: [{ id: 'pk2', name: 'MacBook', created_at: daysAgo(30), last_used_at: daysAgo(3) }] };

// ---------- helpers ----------
function send(res: ServerResponse, status: number, body?: unknown, headers: Record<string, string> = {}) {
  res.statusCode = status;
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  if (body === undefined) return res.end();
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}
const err = (res: ServerResponse, status: number, error: string, code: string) => send(res, status, { error, code });
async function readBody(req: IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const t = Buffer.concat(chunks).toString('utf8');
  try { return t ? JSON.parse(t) : {}; } catch { return {}; }
}
const cookie = (req: IncomingMessage) => /(?:^|;\s*)gsmc_session=([^;]+)/.exec(req.headers.cookie ?? '')?.[1];
const setCookie = (t: string) => ({ 'set-cookie': `gsmc_session=${t}; Path=/; HttpOnly; SameSite=Strict` });
const staffRow = (s: any) => ({ ...staffOut(s), disabled: !!s.disabled, last_login_at: s.last_login_at, invited: !s.last_login_at, created_at: daysAgo(200) });
const customerOut = (c: any) => { const { credit, ...rest } = c; void credit; return rest; };
const meBody = (sess: Session) => ({ staff: staffOut(STAFF.find((s) => s.id === sess.staffId)!), csrf: sess.csrf, stage: sess.stage });
const staffOut = (s: (typeof STAFF)[number]) => ({ id: s.id, email: s.email, name: s.name, role: s.role, mfa: { ...s.mfa, passkeys: passkeys[s.id]?.length ?? s.mfa.passkeys } });

function list(rows: any[], u: URL, search: (r: any) => string, filters: Record<string, (r: any, v: string) => boolean> = {}) {
  const q = (u.searchParams.get('q') ?? '').toLowerCase().trim();
  let out = rows.filter((r) => !q || search(r).toLowerCase().includes(q));
  for (const [k, f] of Object.entries(filters)) { const v = u.searchParams.get(k); if (v) out = out.filter((r) => f(r, v)); }
  const sort = u.searchParams.get('sort'); const dir = u.searchParams.get('order') === 'asc' ? 1 : -1;
  if (sort) out = [...out].sort((a, b) => { const x = a[sort], y = b[sort]; return (x == null ? 1 : y == null ? -1 : x > y ? 1 : x < y ? -1 : 0) * dir; });
  const per = Math.min(100, Number(u.searchParams.get('per_page') ?? 25) || 25);
  const page = Math.max(1, Number(u.searchParams.get('page') ?? 1) || 1);
  return { items: out.slice((page - 1) * per, page * per), total: out.length, page, per_page: per };
}
const cust = (r: any) => `${r.customer?.email ?? ''} ${r.customer?.name ?? ''} ${r.customer?.company ?? ''}`;
const log = (s: Session, action: string, target: string | null, details: unknown = {}) => {
  const st = STAFF.find((x) => x.id === s.staffId)!;
  audit.unshift({ id: Date.now(), actor_id: st.id, actor: st.email, action, target, ip: '127.0.0.1', details, at: iso(Date.now()) });
};

function series() {
  const signups: any[] = [], revenue: any[] = [];
  for (let d = 29; d >= 0; d--) {
    const date = new Date(NOW - d * DAY).toISOString().slice(0, 10);
    const weekend = [0, 6].includes(new Date(date).getUTCDay());
    signups.push({ date, count: Math.max(0, Math.round((weekend ? 1 : 3) + Math.sin(d / 3) * 2 + (rnd() * 3))) });
    revenue.push({ date, currency: 'USD', cents: Math.round((weekend ? 4000 : 14000) + rnd() * 18000 + (d % 30 === 1 ? 30000 : 0)) });
    revenue.push({ date, currency: 'XOF', cents: Math.round((weekend ? 1 : 3) + rnd() * 6) * 650000 });
  }
  return { signups, revenue };
}
const SERIES = series();

// ---------- router ----------
async function handle(req: IncomingMessage, res: ServerResponse) {
  const u = new URL(req.url ?? '/', 'http://mock');
  const path = u.pathname.replace(/^\/api/, '') || '/';
  const method = req.method ?? 'GET';
  const body = method === 'GET' ? {} : await readBody(req);
  const sid = cookie(req);
  const sess = sid ? sessions.get(sid) : undefined;
  await new Promise((r) => setTimeout(r, 60 + Math.random() * 120)); // a little latency

  if (path === '/health') return send(res, 200, { ok: true, version: 'mock', db: 'memory' });

  // ---- auth (no CSRF before a session exists) ----
  if (path === '/auth/login/start' && method === 'POST') {
    const st = STAFF.find((s) => s.email === String(body.email ?? '').toLowerCase().trim());
    if (st) pending.set(st.email, st.id);
    return send(res, 204);
  }
  if (path === '/auth/login/verify' && method === 'POST') {
    const id = pending.get(String(body.email ?? '').toLowerCase().trim());
    if (!id || !/^\d{6}$/.test(String(body.code ?? ''))) return err(res, 400, 'Code invalide ou expiré.', 'invalid_code');
    const st = STAFF.find((s) => s.id === id)!;
    const methods = [...(st.mfa.totp ? ['totp'] : []), ...((passkeys[st.id]?.length ?? 0) > 0 ? ['passkey'] : [])];
    const t = token(), csrf = token();
    sessions.set(t, { staffId: id, stage: methods.length ? 'mfa' : 'enrol', csrf });
    return send(res, 200, { mfa: methods[0] ?? null, methods, enrol_required: !methods.length, csrf }, setCookie(t));
  }
  if (path === '/auth/login/totp' && method === 'POST') {
    if (!sess || sess.stage !== 'mfa') return err(res, 401, 'Recommencez la connexion', 'unauthenticated');
    if (req.headers['x-csrf'] !== sess.csrf) return err(res, 403, 'Jeton CSRF manquant ou invalide.', 'csrf');
    if (!/^\d{6}$/.test(String(body.code ?? ''))) return err(res, 401, 'Code de double authentification incorrect', 'invalid_second_factor');
    sess.stage = 'full'; sess.csrf = token();
    return send(res, 200, meBody(sess));
  }
  if (path === '/auth/passkey/options' && method === 'POST') {
    return send(res, 200, { challenge: 'bW9jay1jaGFsbGVuZ2U', timeout: 60000, rpId: 'localhost', allowCredentials: [], userVerification: 'preferred' });
  }
  if (path === '/auth/passkey/verify' && method === 'POST') return err(res, 400, 'Clé d’accès non reconnue (API de démonstration).', 'passkey_failed');
  if (path === '/auth/logout' && method === 'POST') { if (sid) sessions.delete(sid); return send(res, 204, undefined, { 'set-cookie': 'gsmc_session=; Path=/; Max-Age=0' }); }
  if (path === '/auth/me' && method === 'GET') {
    if (!sess) return err(res, 401, 'Non connecté', 'unauthenticated');
    return send(res, 200, meBody(sess));
  }

  if (!sess || sess.stage === 'mfa') return err(res, 401, 'Non connecté', 'unauthenticated');
  if (method !== 'GET' && req.headers['x-csrf'] !== sess.csrf) return err(res, 403, 'Jeton CSRF manquant ou invalide.', 'csrf');
  const me = STAFF.find((s) => s.id === sess.staffId)!;
  // Enrolment stage: only second-factor setup (and sign-out) is allowed.
  if (sess.stage === 'enrol' && !/^\/auth\/(totp\/(setup|enable)|passkeys|logout)/.test(path)) return err(res, 401, 'Configurez d\'abord un second facteur', 'mfa_enrolment_required');

  if (path === '/auth/totp/setup' && method === 'POST') {
    // Same answer as console/api: the URI only; the console draws the QR code itself.
    return send(res, 200, { secret: 'JBSWY3DPEHPK3PXP', otpauth_url: `otpauth://totp/GSM%20Cloud:${encodeURIComponent(me.email)}?secret=JBSWY3DPEHPK3PXP&issuer=GSM%20Cloud` });
  }
  if (path === '/auth/totp/enable' && method === 'POST') { if (!/^\d{6}$/.test(String(body.code ?? ''))) return err(res, 422, 'Code incorrect : vérifiez l\'heure de votre téléphone et réessayez', 'invalid_second_factor'); me.mfa.totp = true; sess.stage = 'full'; sess.csrf = token(); return send(res, 200, meBody(sess)); }
  if (path === '/auth/totp/disable' && method === 'POST') { me.mfa.totp = false; return send(res, 200, { ok: true }); }
  if (path === '/auth/passkeys' && method === 'GET') return send(res, 200, passkeys[me.id] ?? []);
  if (path === '/auth/passkeys/register/options' && method === 'POST') return send(res, 200, { challenge: 'bW9jaw', rp: { name: 'GSM Cloud', id: 'localhost' }, user: { id: 'MQ', name: me.email, displayName: me.name }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }], timeout: 60000 });
  if (path === '/auth/passkeys/register/verify' && method === 'POST') return err(res, 400, 'Enregistrement impossible avec l’API de démonstration.', 'passkey_failed');
  let m = /^\/auth\/passkeys\/([^/]+)$/.exec(path);
  if (m && method === 'DELETE') { passkeys[me.id] = (passkeys[me.id] ?? []).filter((p) => p.id !== m![1]); return send(res, 204); }

  if (path === '/dashboard') {
    const by = (s: string) => customers.filter((c) => c.status === s).length;
    const usdMrr = customers.filter((c) => c.currency === 'USD').reduce((s, c) => s + c.mrr_cents, 0);
    return send(res, 200, {
      mrr_cents: usdMrr, currency: 'USD', mrr: ['USD', 'XOF'].map((cur) => ({ currency: cur, cents: customers.filter((c) => c.currency === cur).reduce((s, c) => s + c.mrr_cents, 0) })),
      customers: { total: customers.filter((c) => c.status !== 'closed').length, active: by('active'), trialing: by('trialing'), past_due: by('past_due'), suspended: by('suspended'), closed: by('closed') },
      servers: { total: servers.length, online: servers.filter((s) => s.status === 'online').length, offline: servers.filter((s) => s.status === 'offline').length },
      signups_30d: SERIES.signups, revenue_30d: SERIES.revenue, churn_rate_30d: 0.021, failed_payments_7d: payments.filter((p) => p.status === 'failed').length, open_alerts: alerts.filter((a) => !a.resolved_at).length,
    });
  }

  // ---- customers ----
  if (path === '/customers' && method === 'GET') {
    if (u.searchParams.get('sort') === 'mrr_cents' && !u.searchParams.get('currency')) return err(res, 422, 'Le tri par MRR exige une devise (filtre currency)', 'currency_required');
    return send(res, 200, list(customers.map(customerOut), u, (c) => `${c.email} ${c.name} ${c.company ?? ''}`, {
      status: (c, v) => c.status === v, plan: (c, v) => c.plan?.code === v, country: (c, v) => c.country === v.toUpperCase(), currency: (c, v) => c.currency === v, tag: (c, v) => c.tags.includes(v),
    }));
  }
  m = /^\/customers\/([^/]+)(?:\/(\w+))?(?:\/([^/]+))?$/.exec(path);
  if (m) {
    const c = customers.find((x) => x.id === m![1]);
    if (!c) return err(res, 404, 'Client introuvable.', 'not_found');
    const [, id, action, sub] = m;
    const detail = () => ({
      ...customerOut(c), credit_balance_cents: c.credit, credit_balance: [{ currency: c.currency, cents: c.credit }],
      panels: panels.filter((p) => p.customer.id === id), subscription: subscriptions.find((s) => s.customer_id === id) ?? null, servers: servers.filter((s) => s.customer.id === id),
      invoices: invoices.filter((i) => i.customer.id === id).slice(-10).reverse(), payments: payments.filter((p) => p.customer.id === id).slice(-10).reverse(),
      notes: notes[id] ?? [], events: events[id] ?? [],
    });
    const ev = (type: string, message: string, details: unknown = {}, visible = true) => { (events[id] ??= []).unshift({ id: Date.now(), type, message, details, visible_to_customer: visible, created_at: iso(Date.now()) }); };
    if (!action && method === 'GET') return send(res, 200, detail());
    if (!action && method === 'PATCH') { Object.assign(c, body); log(sess, 'customer.update', id, body); return send(res, 200, customerOut(c)); }
    if (action === 'suspend') { if (!body.reason) return err(res, 422, 'Motif obligatoire.', 'validation_failed'); if (c.status === 'suspended') return err(res, 409, 'Déjà suspendu', 'already_suspended'); c.status = 'suspended'; c.suspend_reason = body.reason; ev('suspended', `Panneau en lecture seule : ${body.reason}`, { reason: body.reason }); log(sess, 'customer.suspend', id, body); return send(res, 200, customerOut(c)); }
    if (action === 'unsuspend') { if (c.status !== 'suspended') return err(res, 409, 'Non suspendu', 'not_suspended'); c.status = 'active'; c.suspend_reason = null; ev('unsuspended', 'Panneau de nouveau modifiable'); log(sess, 'customer.unsuspend', id); return send(res, 200, customerOut(c)); }
    if (action === 'close') {
      if (!['owner', 'admin'].includes(me.role)) return err(res, 403, 'Réservé au propriétaire et aux administrateurs.', 'forbidden');
      if (String(body.confirm ?? '').toLowerCase() !== c.email.toLowerCase()) return err(res, 422, 'L’e-mail de confirmation ne correspond pas.', 'confirmation_mismatch');
      c.status = 'closed'; c.mrr_cents = 0; c.closed_at = iso(Date.now()); ev('closed', `Compte fermé : ${body.reason}`); log(sess, 'customer.close', id, body); return send(res, 200, customerOut(c));
    }
    if (action === 'impersonate') { if (!body.reason) return err(res, 422, 'Motif obligatoire.', 'reason_required'); ev('impersonation', `Connexion de l’équipe (${me.name}) : ${body.reason}`, { reason: body.reason }); log(sess, 'customer.impersonate', id, body); return send(res, 200, { url: `/api/mock-impersonation?c=${id}`, expires_at: iso(Date.now() + 60_000) }); }
    if (action === 'credit') { c.credit += Number(body.amount_cents ?? 0); ev('credit', `Avoir ajouté : ${body.reason}`, body); log(sess, 'customer.credit', id, body); return send(res, 201, { id: Date.now(), amount_cents: body.amount_cents, currency: body.currency, reason: body.reason, created_at: iso(Date.now()), balance_cents: c.credit }); }
    if (action === 'notes' && method === 'POST') { const n = { id: Date.now(), body: String(body.body ?? ''), author: { id: me.id, name: me.name }, created_at: iso(Date.now()) }; (notes[id] ??= []).unshift(n); c.notes_count = notes[id].length; log(sess, 'customer.note', id); return send(res, 201, n); }
    if (action === 'notes' && sub && method === 'DELETE') { notes[id] = (notes[id] ?? []).filter((n) => String(n.id) !== sub); c.notes_count = notes[id].length; return send(res, 204); }
  }
  if (path === '/mock-impersonation') return send(res, 200, { info: 'Lien de connexion « en tant que » (API de démonstration).' });

  // ---- plans & subscriptions ----
  if (path === '/plans' && method === 'GET') return send(res, 200, PLANS);
  if (path === '/subscriptions' && method === 'GET') return send(res, 200, list(subscriptions, u, cust, { status: (s, v) => s.status === v, plan: (s, v) => s.plan.code === v, provider: (s, v) => s.provider === v }));
  m = /^\/subscriptions\/([^/]+)\/(change-plan|cancel|resume)$/.exec(path);
  if (m && method === 'POST') {
    const s = subscriptions.find((x) => x.id === m![1]); if (!s) return err(res, 404, 'Abonnement introuvable.', 'not_found');
    const c = customers.find((x) => x.id === s.customer_id);
    if (m[2] === 'change-plan') {
      const p = PLANS.find((x) => String(x.id) === String(body.plan_id)); if (!p) return err(res, 422, 'Forfait inconnu.', 'validation_failed');
      if (p.id === s.plan.id) return err(res, 409, 'C’est déjà le forfait de cet abonnement', 'same_plan');
      const prorate = body.prorate !== false;
      if (prorate && p.currency !== s.currency && s.status !== 'trialing') return err(res, 422, 'Proratisation impossible entre deux devises : changez sans proratiser', 'currency_mismatch');
      const newAmount = p.base_cents + Math.max(0, s.servers_billed - p.included_servers) * p.extra_server_cents;
      const start = Date.parse(s.current_period_start), end = Date.parse(s.current_period_end), left = Math.max(0, Math.min(1, (end - Date.now()) / (end - start)));
      const credit = prorate ? Math.round(s.amount_cents * left) : 0, charge = prorate ? Math.round(newAmount * left) : 0;
      const proration = { preview: !!body.preview || u.searchParams.get('preview') === '1', credit_cents: credit, charge_cents: charge, net_cents: charge - credit, invoice_id: null, credit_id: null, new_amount_cents: newAmount, currency: p.currency, servers: s.servers_billed, period_start: s.current_period_start, period_end: s.current_period_end };
      if (proration.preview) return send(res, 200, { subscription: s, proration });
      s.plan = p; s.currency = p.currency; s.amount_cents = newAmount;
      if (c) { c.plan = { code: p.code, name: p.name }; c.mrr_cents = newAmount; c.currency = p.currency; }
      log(sess, 'subscription.change_plan', s.id, body);
      return send(res, 200, { subscription: s, proration });
    }
    if (m[2] === 'cancel') { if (body.at_period_end !== false) s.cancel_at_period_end = true; else { s.status = 'canceled'; s.canceled_at = iso(Date.now()); if (c) c.mrr_cents = 0; } }
    if (m[2] === 'resume') { s.cancel_at_period_end = false; if (s.status === 'canceled') { s.status = 'active'; s.canceled_at = null; } }
    log(sess, `subscription.${m[2]}`, s.id, body);
    return send(res, 200, s);
  }

  // ---- billing ----
  if (path === '/invoices' && method === 'GET') return send(res, 200, list([...invoices].reverse(), u, (i) => `${i.number} ${cust(i)}`, { status: (i, v) => i.status === v }));
  m = /^\/invoices\/([^/]+)(?:\/(void|mark-paid|pdf))?$/.exec(path);
  if (m) {
    const inv = invoices.find((x) => x.id === m![1]); if (!inv) return err(res, 404, 'Facture introuvable.', 'not_found');
    if (!m[2]) return send(res, 200, inv);
    if (m[2] === 'pdf') { res.setHeader('content-type', 'text/plain; charset=utf-8'); return res.end(`Facture ${inv.number} (PDF simulé par l'API de démonstration)`); }
    if (m[2] === 'void') { inv.status = 'void'; log(sess, 'invoice.void', inv.id); return send(res, 200, inv); }
    if (m[2] === 'mark-paid') { inv.status = 'paid'; inv.paid_at = iso(Date.now()); log(sess, 'invoice.mark_paid', inv.id, body); return send(res, 200, inv); }
  }
  if (path === '/payments' && method === 'GET') return send(res, 200, list([...payments].reverse(), u, (p) => `${p.provider_ref} ${cust(p)}`, { status: (p, v) => p.status === v, provider: (p, v) => p.provider === v, method: (p, v) => p.method === v }));
  m = /^\/payments\/([^/]+)\/refund$/.exec(path);
  if (m && method === 'POST') {
    const p = payments.find((x) => x.id === m![1]); if (!p) return err(res, 404, 'Paiement introuvable.', 'not_found');
    if (!(body.amount_cents > 0)) return err(res, 422, 'Montant de remboursement invalide.', 'validation_failed');
    if (body.amount_cents > p.amount_cents - (p.refunded_cents ?? 0)) return err(res, 422, 'Montant supérieur au reste remboursable', 'amount_too_high');
    p.refunded_cents = (p.refunded_cents ?? 0) + body.amount_cents; if (p.refunded_cents === p.amount_cents) p.status = 'refunded';
    log(sess, 'payment.refund', p.id, body);
    const manual = p.provider === 'cinetpay';
    return send(res, 200, { payment: p, refund: { id: Date.now(), amount_cents: body.amount_cents, provider_ref: null, status: manual ? 'manual' : 'succeeded' }, notice: manual ? 'CinetPay n’a pas d’API de remboursement : effectuez le remboursement depuis le tableau de bord CinetPay.' : null });
  }

  // ---- servers & panels ----
  if (path === '/servers' && method === 'GET') return send(res, 200, list(servers, u, (s) => `${s.name} ${s.ip} ${cust(s)}`, { status: (s, v) => s.status === v, region: (s, v) => s.region.includes(v) }));
  if (path === '/panels' && method === 'GET') return send(res, 200, list(panels, u, (p) => `${p.url} ${cust(p)}`, { status: (p, v) => p.status === v, version: (p, v) => p.version.startsWith(v) }));
  m = /^\/panels\/([^/]+)\/(upgrade|restart)$/.exec(path);
  if (m && method === 'POST') {
    const p = panels.find((x) => x.id === m![1]); if (!p) return err(res, 404, 'Panneau introuvable.', 'not_found');
    if (m[2] === 'upgrade') { if (!/^\d+\.\d+\.\d+/.test(String(body.version ?? ''))) return err(res, 422, 'Version invalide.', 'invalid_version'); p.status = 'upgrading'; setTimeout(() => { p.status = 'running'; p.version = body.version; }, 8000); }
    else { p.status = 'restarting'; setTimeout(() => { p.status = 'running'; }, 4000); }
    log(sess, `panel.${m[2]}`, p.id, body); return send(res, 202, p);
  }

  // ---- licences ----
  if (path === '/licences' && method === 'GET') return send(res, 200, list(licences, u, (l) => `${l.licence_id} ${l.licensee}`, { status: (l, v) => l.status === v }));
  if (path === '/licences' && method === 'POST') {
    if (!body.licensee || !(body.max_servers >= 1)) return err(res, 422, 'Titulaire et nombre de serveurs obligatoires.', 'invalid');
    const lid = `L-${new Date().toISOString().slice(0, 10)}-${Math.random().toString(16).slice(2, 8)}`;
    const l: any = { id: licences.length + 1, licence_id: lid, licensee: body.licensee, customer_id: body.customer_id ?? null, edition: 'hebergeurs', max_servers: body.max_servers, features: body.features ?? [], issued_at: null, expires_at: iso(Date.now() + (body.months ?? 12) * 30 * DAY), status: 'pending', servers_reported: null, has_file: false };
    l.request = requestFor(l);
    licences.unshift(l); log(sess, 'licence.request', lid, body);
    return send(res, 201, l);
  }
  m = /^\/licences\/([^/]+)(?:\/(signed|file|revoke))?$/.exec(path);
  if (m) {
    const l = licences.find((x) => String(x.id) === m![1]); if (!l) return err(res, 404, 'Licence introuvable.', 'not_found');
    if (!m[2]) return send(res, 200, { ...l, request: l.request ?? requestFor(l) });
    if (m[2] === 'signed') { let f: any; try { f = JSON.parse(body.licence_file); } catch { /* invalid */ } if (f?.format !== 'gsm-licence-1') return err(res, 422, 'Fichier de licence invalide ou signature non reconnue.', 'invalid_signature'); l.has_file = true; l.status = 'active'; l.issued_at = iso(Date.now()); log(sess, 'licence.signed', l.licence_id); return send(res, 200, l); }
    if (m[2] === 'file') { res.setHeader('content-disposition', `attachment; filename="${l.licence_id}.licence.json"`); return send(res, 200, { format: 'gsm-licence-1', kid: 'gsm-2026-1', payload: 'bW9jaw', signature: 'bW9jaw' }); }
    if (m[2] === 'revoke') { l.status = 'revoked'; log(sess, 'licence.revoke', l.licence_id, body); return send(res, 200, l); }
  }

  // ---- ops ----
  if (path === '/alerts' && method === 'GET') {
    const st = u.searchParams.get('status') ?? 'all';
    return send(res, 200, alerts.filter((a) => st === 'all' || (st === 'open' ? !a.resolved_at : !!a.resolved_at)).sort((a, b) => Number(!!a.resolved_at) - Number(!!b.resolved_at)));
  }
  m = /^\/alerts\/([^/]+)\/resolve$/.exec(path);
  if (m && method === 'POST') { const a = alerts.find((x) => String(x.id) === m![1]); if (a) a.resolved_at = iso(Date.now()); log(sess, 'alert.resolve', m[1]); return send(res, 200, a); }
  if (path === '/audit' && method === 'GET') {
    const f = (k: string) => u.searchParams.get(k) ?? '';
    const rows = audit.filter((e) => (!f('actor') || String(e.actor_id) === f('actor') || String(e.actor ?? '').includes(f('actor'))) && (!f('action') || e.action.includes(f('action'))) && (!f('target') || String(e.target ?? '').includes(f('target')))
      && (!f('from') || e.at >= f('from')) && (!f('to') || e.at.slice(0, 10) <= f('to')));
    const per = Number(f('per_page') || 50), page = Number(f('page') || 1);
    return send(res, 200, { items: rows.slice((page - 1) * per, page * per), total: rows.length, page, per_page: per });
  }
  if (path === '/staff') {
    if (me.role !== 'owner') return err(res, 403, 'Réservé au propriétaire.', 'forbidden');
    if (method === 'GET') return send(res, 200, STAFF.map(staffRow));
    if (method === 'POST') { const s = { id: STAFF.length + 1, email: body.email, name: body.name || body.email, role: body.role, mfa: { totp: false, passkeys: 0 }, last_login_at: null }; STAFF.push(s); log(sess, 'staff.invite', body.email); return send(res, 201, s); }
  }
  m = /^\/staff\/([^/]+)$/.exec(path);
  if (m) {
    if (me.role !== 'owner') return err(res, 403, 'Réservé au propriétaire.', 'forbidden');
    const i = STAFF.findIndex((s) => String(s.id) === m![1]); if (i < 0) return err(res, 404, 'Membre introuvable.', 'not_found');
    if (method === 'PATCH') { if (STAFF[i].id === me.id) return err(res, 422, 'Vous ne pouvez pas modifier votre propre compte ici', 'self_change'); Object.assign(STAFF[i], body.role ? { role: body.role } : {}, body.disabled != null ? { disabled: body.disabled } : {}); log(sess, 'staff.update', STAFF[i].email, body); return send(res, 200, staffRow(STAFF[i])); }
    if (method === 'DELETE') { log(sess, 'staff.remove', STAFF[i].email); STAFF.splice(i, 1); return send(res, 204); }
  }
  if (path === '/settings') {
    if (method === 'GET') return send(res, 200, settings);
    if (method === 'PUT') {
      const prov: any = { ...settings.providers };
      for (const [k, v] of Object.entries<any>(body.providers ?? {})) { if (v?.enabled && !prov[k]?.configured) return err(res, 422, `Prestataire ${k} non configuré (variables d’environnement absentes)`, 'provider_not_configured'); prov[k] = { ...prov[k], enabled: !!v?.enabled }; }
      settings = { ...settings, ...body, providers: prov }; log(sess, 'settings.update', null); return send(res, 200, settings);
    }
  }
  return err(res, 404, `Route inconnue dans l'API de démonstration : ${method} ${path}`, 'not_found');
}

export function mockApi(): Plugin {
  return {
    name: 'gsm-console-mock-api',
    apply: 'serve',
    configureServer(server) {
      server.config.logger.info('  ➜  Mock API: /api is served from memory (mock/server.ts)');
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith('/api/')) return next();
        handle(req, res).catch((e) => { console.error(e); send(res, 500, { error: 'Erreur interne du mock', code: 'mock_error' }); });
      });
    },
  };
}
