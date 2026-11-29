/**
 * npm run seed            → creates the first owner from CONSOLE_OWNER_EMAIL (and CONSOLE_OWNER_NAME)
 * npm run seed -- --demo  → also adds demonstration data (refused in production unless CONSOLE_ALLOW_DEMO=1).
 * Demo rows are flagged is_demo, tagged "démo", and use addresses under demo.example (reserved domain).
 */
import { generateKeyPairSync, sign } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.js';
import { migrate, openDb, type Db, type Queryable } from './db/index.js';
import { audit } from './lib/audit.js';
import { runAlerts } from './services/alerts.js';
import { addInterval, createInvoice, periodAmount, recordPayment, renewalLines, settleInvoice } from './services/billing.js';
import { LICENCE_FORMAT } from './services/licences.js';
import { getSettings } from './services/settings.js';

export async function seedOwner(db: Queryable, email: string, name: string) {
  const e = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new Error('CONSOLE_OWNER_EMAIL is not a valid e-mail address');
  const existing = (await db.query(`SELECT id, role FROM staff WHERE lower(email)=$1`, [e])).rows[0];
  if (existing) return { id: existing.id, created: false };
  const r = (await db.query(`INSERT INTO staff (email, name, role) VALUES ($1,$2,'owner') RETURNING id`, [e, name])).rows[0];
  await audit(db, { system: 'seed' }, 'staff.seed_owner', `staff:${r.id}`, { email: e });
  return { id: r.id, created: true };
}

// Deterministic pseudo-random numbers: the demo data is the same on every run.
function prng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}

const DEMO = [
  { name: 'Awa Kouadio', company: 'Boulangerie Kouadio', country: 'CI', phone: '+225 07 08 12 34 56', status: 'active', xof: true },
  { name: 'Moussa Bamba', company: 'Garage Bamba', country: 'CI', phone: '+225 05 44 21 90 11', status: 'active', xof: true },
  { name: 'Fatou Diop', company: 'Diop Couture', country: 'SN', phone: '+221 77 123 45 67', status: 'active', xof: true },
  { name: 'Cheikh Ndiaye', company: 'Ndiaye Immobilier', country: 'SN', phone: '+221 76 987 65 43', status: 'past_due', xof: true },
  { name: 'Aminata Traoré', company: 'École Les Lauriers', country: 'CI', phone: '+225 01 02 03 04 05', status: 'suspended', xof: true },
  { name: 'Yao Konan', company: 'Konan Transports', country: 'CI', phone: '+225 07 77 66 55 44', status: 'trialing', xof: true },
  { name: 'Mariam Sow', company: 'Sow Pharma', country: 'SN', phone: '+221 78 555 44 33', status: 'active', xof: false },
  { name: 'Ibrahima Fall', company: 'Fall Digital', country: 'SN', phone: '+221 70 111 22 33', status: 'active', xof: false },
  { name: 'Claire Martin', company: 'Atelier Martin', country: 'FR', phone: '+33 6 12 34 56 78', status: 'active', xof: false },
  { name: 'Julien Bernard', company: 'Bernard & Fils', country: 'FR', phone: '+33 6 98 76 54 32', status: 'active', xof: false },
  { name: 'Sophie Laurent', company: 'Agence Laurent Web', country: 'FR', phone: '+33 7 11 22 33 44', status: 'active', xof: false },
  { name: 'Thomas Petit', company: null, country: 'FR', phone: null, status: 'trialing', xof: false },
  { name: 'Nadia Benali', company: 'Benali Conseil', country: 'FR', phone: '+33 6 55 44 33 22', status: 'past_due', xof: false },
  { name: 'Koffi Assi', company: 'Assi Agro', country: 'CI', phone: '+225 05 06 07 08 09', status: 'active', xof: false },
  { name: 'Adjoua N\'Guessan', company: 'N\'Guessan Events', country: 'CI', phone: '+225 07 01 01 01 01', status: 'active', xof: true },
  { name: 'Ousmane Cissé', company: 'Cissé Logistique', country: 'SN', phone: '+221 77 000 11 22', status: 'suspended', xof: false },
  { name: 'Émilie Rousseau', company: 'Rousseau Design', country: 'FR', phone: '+33 6 00 11 22 33', status: 'closed', xof: false },
  { name: 'Serge Yapi', company: 'Yapi Hébergement', country: 'CI', phone: '+225 01 23 45 67 89', status: 'active', xof: false },
  { name: 'Khady Sarr', company: 'Sarr Formation', country: 'SN', phone: '+221 76 333 22 11', status: 'trialing', xof: false },
  { name: 'Lucas Moreau', company: 'Moreau Studio', country: 'FR', phone: '+33 7 99 88 77 66', status: 'active', xof: false },
] as const;

const slug = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const DAY = 86_400_000;

export async function seedDemo(db: Db, now = new Date()) {
  if ((await db.query(`SELECT 1 FROM customers WHERE is_demo LIMIT 1`)).rows.length) return { created: false };
  const rnd = prng(20261129);
  const settings = await getSettings(db);
  const usd = (await db.query(`SELECT * FROM plans WHERE code='cloud-standard'`)).rows[0];
  await db.query(`INSERT INTO plans (code, name, base_cents, included_servers, extra_server_cents, currency, interval, edition)
    VALUES ('cloud-standard-xof', 'Cloud Standard (F CFA)', 600000, 3, 120000, 'XOF', 'month', 'cloud') ON CONFLICT (code) DO NOTHING`);
  const xof = (await db.query(`SELECT * FROM plans WHERE code='cloud-standard-xof'`)).rows[0];
  // Second USD plan, so that a change of plan can be shown with real figures in demos.
  await db.query(`INSERT INTO plans (code, name, base_cents, included_servers, extra_server_cents, currency, interval, edition)
    VALUES ('cloud-pro-demo', 'Cloud Pro (démo)', 2900, 10, 149, 'USD', 'month', 'cloud') ON CONFLICT (code) DO NOTHING`);

  for (const [i, d] of DEMO.entries()) {
    await db.tx(async (q) => {
      const plan = d.xof ? xof : usd;
      const created = new Date(now.getTime() - (d.status === 'trialing' ? 3 + i % 7 : 40 + i * 9) * DAY);
      const email = `${slug(d.company ?? d.name)}@demo.example`;
      const c = (await q.query(`INSERT INTO customers (email, name, company, country, phone, status, tags, mfa_enabled, last_login_at, created_at, is_demo)
        VALUES ($1,$2,$3,$4,$5,'active',$6,$7,$8,$9,TRUE) RETURNING id`,
        [email, d.name, d.company, d.country, d.phone, ['démo', d.country === 'FR' ? 'europe' : 'afrique-ouest'], rnd() > 0.4, new Date(now.getTime() - Math.floor(rnd() * 5) * DAY), created])).rows[0];
      const panel = (await q.query(`INSERT INTO panels (customer_id, url, version, status, region, last_seen_at, created_at, is_demo) VALUES ($1,$2,$3,'running',$4,$5,$6,TRUE) RETURNING id`,
        [c.id, `https://${slug(d.company ?? d.name)}.panel.demo.example`, i % 5 === 0 ? '0.2.0' : '0.2.1', d.country === 'FR' ? 'eu-west' : 'af-west', new Date(now.getTime() - 60_000), created])).rows[0];
      const nServers = 1 + Math.floor(rnd() * 6);
      for (let s = 0; s < nServers; s++) {
        const offline = i === 9 && s === 0;
        await q.query(`INSERT INTO servers (customer_id, panel_id, external_id, name, ip, region, status, agent_version, panel_version, sites_count, cpu_pct, mem_pct, disk_pct, last_seen_at, created_at, is_demo)
          VALUES ($1,$2,$3,$4,$5,$6,$7,'0.2.1',$8,$9,$10,$11,$12,$13,$14,TRUE)`,
          [c.id, panel.id, String(s + 1), s === 0 ? 'principal' : `serveur-${s + 1}`, `203.0.113.${(i * 7 + s) % 250 + 1}`, d.country === 'FR' ? 'eu-west' : 'af-west',
            d.status === 'closed' ? 'offline' : 'online', i % 5 === 0 ? '0.2.0' : '0.2.1', Math.floor(rnd() * 25), Math.round(rnd() * 80), Math.round(20 + rnd() * 60), Math.round(10 + rnd() * 70),
            new Date(now.getTime() - (offline ? 45 * 60_000 : d.status === 'closed' ? 20 * DAY : 60_000)), created]);
      }
      const servers = nServers;
      const provider = d.xof ? (i % 2 ? 'cinetpay' : 'paystack') : (i % 2 ? 'paddle' : 'polar');
      const method = d.xof ? 'mobile_money' : 'card';
      if (d.status === 'trialing') {
        const end = new Date(created.getTime() + settings.trial_days * DAY);
        await q.query(`UPDATE customers SET status='trialing' WHERE id=$1`, [c.id]);
        await q.query(`INSERT INTO subscriptions (customer_id, plan_id, status, servers_billed, amount_cents, currency, current_period_start, current_period_end, provider, created_at)
          VALUES ($1,$2,'trialing',$3,$4,$5,$6,$7,$8,$6)`, [c.id, plan.id, servers, periodAmount(plan, servers), plan.currency, created, end, provider]);
        return;
      }
      // Paid history: one invoice per month since sign-up (after a trial), the last one according to the status.
      let start = new Date(created.getTime() + settings.trial_days * DAY);
      const sub = (await q.query(`INSERT INTO subscriptions (customer_id, plan_id, status, servers_billed, amount_cents, currency, current_period_start, current_period_end, provider, created_at)
        VALUES ($1,$2,'active',$3,$4,$5,$6,$7,$8,$9) RETURNING id`, [c.id, plan.id, servers, periodAmount(plan, servers), plan.currency, start, addInterval(start, 'month'), provider, created])).rows[0];
      const actor = { system: 'seed' };
      while (start <= now) {
        const end = addInterval(start, 'month');
        const last = end > now;
        const inv = await createInvoice(q, settings, { customerId: c.id, subscriptionId: sub.id, currency: plan.currency, lines: renewalLines(plan, servers, start, end), kind: 'renewal', periodStart: start, periodEnd: end, now: start, collectNow: false });
        await q.query(`UPDATE invoices SET is_demo=TRUE WHERE id=$1`, [inv.id]);
        const unpaid = last && (d.status === 'past_due' || d.status === 'suspended');
        if (unpaid) {
          const p = await recordPayment(q, { customerId: c.id, invoiceId: inv.id, amount_cents: inv.total_cents, currency: plan.currency, provider, provider_ref: `demo_${inv.number}_f`, method, status: 'failed', failure_reason: d.xof ? 'Solde mobile money insuffisant' : 'Carte refusée par la banque', now: new Date(start.getTime() + DAY) });
          await q.query(`UPDATE payments SET is_demo=TRUE WHERE id=$1`, [p.id]);
          await q.query(`UPDATE invoices SET attempts=2, next_attempt_at=$2 WHERE id=$1`, [inv.id, new Date(start.getTime() + 7 * DAY)]);
        } else if (inv.status === 'open') {
          const p = await recordPayment(q, { customerId: c.id, invoiceId: inv.id, amount_cents: inv.total_cents, currency: plan.currency, provider, provider_ref: `demo_${inv.number}`, method, status: 'succeeded', now: new Date(start.getTime() + 3_600_000) });
          await q.query(`UPDATE payments SET is_demo=TRUE WHERE id=$1`, [p.id]);
          await settleInvoice(q, inv.id, new Date(start.getTime() + 3_600_000), actor);
        }
        await q.query(`UPDATE subscriptions SET current_period_start=$2, current_period_end=$3 WHERE id=$1`, [sub.id, start, end]);
        start = end;
      }
      if (d.status === 'past_due') {
        await q.query(`UPDATE subscriptions SET status='past_due' WHERE id=$1`, [sub.id]);
        await q.query(`UPDATE customers SET status='past_due' WHERE id=$1`, [c.id]);
      } else if (d.status === 'suspended') {
        await q.query(`UPDATE subscriptions SET status='past_due' WHERE id=$1`, [sub.id]);
        await q.query(`UPDATE invoices SET due_at=$2, issued_at=$2 WHERE customer_id=$1 AND status='open'`, [c.id, new Date(now.getTime() - 20 * DAY)]);
        await q.query(`UPDATE customers SET status='suspended', suspended_at=$2, suspend_reason='Facture impayée depuis plus de 14 jours', suspended_by_dunning=TRUE WHERE id=$1`, [c.id, new Date(now.getTime() - 6 * DAY)]);
        await q.query(`UPDATE panels SET read_only=TRUE WHERE customer_id=$1`, [c.id]);
      } else if (d.status === 'closed') {
        await q.query(`UPDATE subscriptions SET status='canceled', canceled_at=$2, cancel_reason='Départ du client (démo)' WHERE id=$1`, [sub.id, new Date(now.getTime() - 10 * DAY)]);
        await q.query(`UPDATE customers SET status='closed', closed_at=$2, close_reason='Départ du client (démo)', purge_after=$3 WHERE id=$1`, [c.id, new Date(now.getTime() - 10 * DAY), new Date(now.getTime() + 20 * DAY)]);
        await q.query(`UPDATE panels SET read_only=TRUE, status='offline' WHERE customer_id=$1`, [c.id]);
      }
      if (i === 0) await q.query(`INSERT INTO customer_notes (customer_id, author, body) VALUES ($1,'Démo','Cliente fidèle, préfère être contactée par WhatsApp. (donnée de démonstration)')`, [c.id]);
    });
  }

  // A hosting-provider licence signed with a throwaway demo key (it will not verify against real keys).
  const hoster = (await db.query(`SELECT id FROM customers WHERE email='yapi-hebergement@demo.example'`)).rows[0];
  const issued = new Date(now.getTime() - 10 * DAY);
  const expires = new Date(now.getTime() + 21 * DAY);
  const payload = { v: 1, id: `L-${now.getUTCFullYear()}-DEMO`, licensee: 'Yapi Hébergement (démo)', edition: 'hebergeurs', max_servers: 5, features: ['resellers', 'white-label', 'provisioning'], issued_at: issued.toISOString(), expires_at: expires.toISOString() };
  const { privateKey } = generateKeyPairSync('ed25519');
  const p64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const file = JSON.stringify({ format: LICENCE_FORMAT, kid: 'demo', payload: p64, signature: sign(null, Buffer.from(`${LICENCE_FORMAT}.${p64}`, 'ascii'), privateKey).toString('base64url') }, null, 2);
  await db.query(`INSERT INTO licences (licence_id, licensee, customer_id, max_servers, features, months, request_json, signed_file, kid, issued_at, expires_at, status, servers_reported, created_at, is_demo)
    VALUES ($1,$2,$3,5,$4,1,$5,$6,'demo',$7,$8,'active',4,$7,TRUE) ON CONFLICT (licence_id) DO NOTHING`,
    [payload.id, payload.licensee, hoster?.id ?? null, payload.features, JSON.stringify({ format: 'gsm-licence-request-1', payload, note: 'Licence de démonstration' }, null, 2), file, issued, expires]);
  await runAlerts(db, now);
  await audit(db, { system: 'seed' }, 'seed.demo', null, { customers: DEMO.length });
  return { created: true };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const cfg = loadConfig();
  const db = await openDb(cfg.databaseUrl);
  await migrate(db);
  const email = process.env.CONSOLE_OWNER_EMAIL;
  if (email) {
    const r = await seedOwner(db, email, process.env.CONSOLE_OWNER_NAME ?? 'Propriétaire');
    console.log(r.created ? `Propriétaire créé : ${email}. Connectez-vous avec cette adresse : un code vous sera envoyé, puis configurez un second facteur.` : `Le compte ${email} existe déjà.`);
  } else console.log('CONSOLE_OWNER_EMAIL non défini : aucun propriétaire créé.');
  if (process.argv.includes('--demo')) {
    if (cfg.production && process.env.CONSOLE_ALLOW_DEMO !== '1') { console.error('Données de démonstration refusées en production (CONSOLE_ALLOW_DEMO=1 pour forcer).'); process.exit(2); }
    const r = await seedDemo(db);
    console.log(r.created ? 'Données de démonstration ajoutées (marquées « démo », adresses @demo.example).' : 'Données de démonstration déjà présentes.');
  }
  await db.close();
}
