import type { Queryable } from '../db/index.js';

export interface Actor { id: number; email: string; name: string; role: Role; ip: string | null }
export type Role = 'owner' | 'admin' | 'support' | 'finance' | 'readonly';
export const ROLES: Role[] = ['owner', 'admin', 'support', 'finance', 'readonly'];

/** "system" stands for the background jobs and provider webhooks. */
export type AuditActor = Actor | { system: string; ip?: string | null };

const SECRET_KEYS = /(secret|token|password|code|signature|licence_file|key)$/i;

/** Never lets a secret-looking field reach the audit log. */
function scrub(details: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(details)) {
    if (SECRET_KEYS.test(k)) continue;
    out[k] = v && typeof v === 'object' && !Array.isArray(v) ? scrub(v as Record<string, unknown>) : v;
  }
  return out;
}

export async function audit(q: Queryable, actor: AuditActor, action: string, target: string | null, details: Record<string, unknown> = {}) {
  const isStaff = 'id' in actor;
  await q.query(`INSERT INTO audit_log (actor_id, actor, action, target, ip, details) VALUES ($1,$2,$3,$4,$5,$6)`, [
    isStaff ? actor.id : null, isStaff ? actor.email : `system:${actor.system}`, action, target, actor.ip ?? null, JSON.stringify(scrub(details)),
  ]);
}
