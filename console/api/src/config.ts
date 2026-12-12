import { createHash } from 'node:crypto';

export interface Config {
  production: boolean;
  databaseUrl: string;
  /** 32-byte key derived from APP_KEY: encrypts TOTP secrets, keys HMACs (login codes, impersonation links). */
  appKey: Buffer;
  /** Public origin of the console (WebAuthn relying party, links in e-mails). */
  publicUrl: string;
  /** Origin of the marketing site, which serves install.sh (empty: derived from publicUrl without "console."). */
  siteUrl: string;
  /** Extra host name that serves only the customer portal on every path (e.g. app.example.com); optional. */
  portalHost: string;
  cookieSecure: boolean;
  sessionTtlHours: number;
  smtpUrl?: string;
  mailFrom: string;
  /** Development only: where e-mails are written when no SMTP relay is configured. */
  mailOutbox: string;
  /** Built web app served by the same process (SPA fallback). */
  webDist: string;
  /** Ed25519 public keys accepted for signed licences, by key id (base64 of the raw 32-byte key, or PEM). */
  licencePublicKeys: Record<string, string>;
  /** Enables the "fake" payment provider (always on outside production). */
  fakePayments: boolean;
  /** Run the background jobs (billing, dunning, alerts) in this process. */
  jobs: boolean;
}

function parseKeys(raw: string | undefined): Record<string, string> {
  if (!raw || !raw.trim()) return {};
  let v: unknown;
  try { v = JSON.parse(raw); } catch { throw new Error('LICENCE_PUBLIC_KEYS must be a JSON object {"kid": "base64 public key"}'); }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('LICENCE_PUBLIC_KEYS must be a JSON object {"kid": "base64 public key"}');
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (!/^[A-Za-z0-9._-]{1,64}$/.test(k) || typeof val !== 'string') throw new Error(`LICENCE_PUBLIC_KEYS: invalid entry ${JSON.stringify(k)}`);
    out[k] = val;
  }
  return out;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const production = env.NODE_ENV === 'production';
  if (production) {
    const missing = ['APP_KEY', 'DATABASE_URL', 'PUBLIC_URL', 'SMTP_URL'].filter((k) => !env[k]);
    if (missing.length) throw new Error(`Missing required settings in production: ${missing.join(', ')}`);
    if (env.APP_KEY!.length < 32) throw new Error('APP_KEY must be at least 32 characters');
    if (env.DATABASE_URL!.startsWith('pglite:')) throw new Error('DATABASE_URL must point to PostgreSQL in production');
  }
  const key = env.APP_KEY ?? 'dev-only-insecure-console-key-change-me';
  return {
    production,
    databaseUrl: env.DATABASE_URL ?? 'pglite:./.data/console',
    appKey: createHash('sha256').update(key).digest(),
    publicUrl: (env.PUBLIC_URL ?? 'http://localhost:5180').replace(/\/+$/, ''),
    siteUrl: (env.SITE_URL ?? '').replace(/\/+$/, ''),
    portalHost: (env.PORTAL_HOST ?? '').trim().toLowerCase(),
    cookieSecure: env.COOKIE_SECURE ? env.COOKIE_SECURE !== 'false' : production,
    sessionTtlHours: Number(env.SESSION_TTL_HOURS ?? 12),
    smtpUrl: env.SMTP_URL,
    mailFrom: env.MAIL_FROM ?? 'Navirack Cloud <console@localhost>',
    mailOutbox: env.MAIL_OUTBOX ?? './.data/outbox',
    webDist: env.WEB_DIST ?? new URL('../../web/dist', import.meta.url).pathname,
    licencePublicKeys: parseKeys(env.LICENCE_PUBLIC_KEYS),
    fakePayments: !production || env.PAYMENT_FAKE === '1',
    jobs: env.JOBS !== 'off',
  };
}
