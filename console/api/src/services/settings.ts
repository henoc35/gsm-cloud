import { z } from 'zod';
import type { Queryable } from '../db/index.js';
import { t } from '../lib/i18n.js';

const providerFlag = z.object({ enabled: z.boolean().default(false) });

export const settingsSchema = z.object({
  company: z.object({
    name: z.string().trim().max(200).default('Navirack Cloud'),
    address: z.string().trim().max(1000).default(''),
    tax_id: z.string().trim().max(100).default(''),
  }).default({ name: 'Navirack Cloud', address: '', tax_id: '' }),
  invoice_prefix: z.string().trim().regex(/^[A-Z0-9]{1,10}$/, t('Prefix: 1 to 10 upper-case letters or digits')).default('GSMC'),
  default_currency: z.enum(['USD', 'XOF', 'EUR']).default('USD'),
  providers: z.object({
    polar: providerFlag.default({ enabled: false }),
    paddle: providerFlag.default({ enabled: false }),
    paystack: providerFlag.default({ enabled: false }),
    cinetpay: providerFlag.default({ enabled: false }),
  }).default({ polar: { enabled: false }, paddle: { enabled: false }, paystack: { enabled: false }, cinetpay: { enabled: false } }),
  trial_days: z.number().int().min(0).max(365).default(14),
  dunning: z.object({
    // Days after the invoice is issued at which a failed collection is retried.
    retry_days: z.array(z.number().int().min(1).max(90)).max(10).default([1, 3, 7])
      .refine((a) => a.every((v, i) => i === 0 || v > a[i - 1]), t('Reminder days must increase')),
    // Days after the due date before the panel goes read-only (sites keep running).
    suspend_after_days: z.number().int().min(1).max(365).default(14),
  }).default({ retry_days: [1, 3, 7], suspend_after_days: 14 }),
});
export type Settings = z.infer<typeof settingsSchema>;

export const DEFAULT_SETTINGS: Settings = settingsSchema.parse({});

export async function getSettings(q: Queryable): Promise<Settings> {
  const row = (await q.query(`SELECT value FROM settings WHERE key='console'`)).rows[0];
  const r = settingsSchema.safeParse(row?.value ?? {});
  return r.success ? r.data : DEFAULT_SETTINGS;
}

export async function saveSettings(q: Queryable, s: Settings) {
  await q.query(`INSERT INTO settings (key, value) VALUES ('console', $1) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=now()`, [JSON.stringify(s)]);
}

/** Deep merge of a partial update (arrays replaced). */
export function mergeSettings(base: any, patch: any): any {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return patch;
  const out: any = { ...base };
  for (const [k, v] of Object.entries(patch)) out[k] = v && typeof v === 'object' && !Array.isArray(v) ? mergeSettings(base?.[k] ?? {}, v) : v;
  return out;
}
