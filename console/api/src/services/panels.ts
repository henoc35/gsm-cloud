import { hash, verify } from '@node-rs/argon2';
import type { Queryable } from '../db/index.js';
import { randomToken } from '../lib/crypto.js';

/**
 * Panel ingestion tokens: "gsmp_<panel id>_<secret>". The id selects the row; the secret is checked against an
 * argon2id hash (a leaked database does not give working tokens).
 */
export async function issuePanelToken(q: Queryable, panelId: number): Promise<string> {
  const secret = randomToken(32);
  await q.query(`UPDATE panels SET token_hash=$2 WHERE id=$1`, [panelId, await hash(secret)]);
  return `gsmp_${panelId}_${secret}`;
}

export async function panelFromToken(q: Queryable, token: string | undefined): Promise<any | null> {
  const m = /^gsmp_(\d{1,9})_([A-Za-z0-9_-]{20,100})$/.exec(token ?? '');
  if (!m) return null;
  const panel = (await q.query(`SELECT * FROM panels WHERE id=$1`, [Number(m[1])])).rows[0];
  if (!panel?.token_hash) return null;
  try { return (await verify(panel.token_hash, m[2])) ? panel : null; } catch { return null; }
}

export async function queueCommand(q: Queryable, panelId: number, kind: 'upgrade' | 'restart' | 'read_only', payload: Record<string, unknown>) {
  await q.query(`INSERT INTO panel_commands (panel_id, kind, payload) VALUES ($1,$2,$3)`, [panelId, kind, JSON.stringify(payload)]);
}

/** Read-only switch of every panel of a customer (suspension): sites keep running, only changes are refused. */
export async function setCustomerReadOnly(q: Queryable, customerId: number, readOnly: boolean) {
  const panels = (await q.query(`UPDATE panels SET read_only=$2 WHERE customer_id=$1 RETURNING id`, [customerId, readOnly])).rows;
  for (const p of panels) await queueCommand(q, p.id, 'read_only', { enabled: readOnly });
}
