import type { Queryable } from '../db/index.js';
import { audit, type AuditActor } from '../lib/audit.js';
import { setCustomerReadOnly } from './panels.js';
import { t } from '../lib/i18n.js';

export async function addEvent(q: Queryable, customerId: number, kind: string, message: string, details: Record<string, unknown> = {}, visible = false, at?: Date) {
  await q.query(`INSERT INTO customer_events (customer_id, kind, message, details, visible_to_customer, created_at) VALUES ($1,$2,$3,$4,$5,COALESCE($6, now()))`,
    [customerId, kind, message, JSON.stringify(details), visible, at ?? null]);
}

/** Suspension: the customer's panel goes read-only; hosted sites keep running. */
export async function suspendCustomer(q: Queryable, customerId: number, reason: string, actor: AuditActor, byDunning: boolean, now: Date) {
  const c = (await q.query(`UPDATE customers SET status='suspended', suspended_at=$3, suspend_reason=$2, suspended_by_dunning=$4
    WHERE id=$1 AND status NOT IN ('suspended','closed') RETURNING id, email`, [customerId, reason, now, byDunning])).rows[0];
  if (!c) return false;
  await setCustomerReadOnly(q, customerId, true);
  await addEvent(q, customerId, 'suspended', byDunning ? t('Account suspended for non-payment: panel read-only, sites stay online') : t('Account suspended: panel read-only, sites stay online'), { reason }, true, now);
  await audit(q, actor, 'customer.suspend', `customer:${customerId}`, { reason, by_dunning: byDunning });
  return true;
}

/** Status a customer goes back to after a suspension. */
export async function statusAfterSuspension(q: Queryable, customerId: number, now: Date): Promise<'trialing' | 'active' | 'past_due'> {
  const overdue = (await q.query(`SELECT 1 FROM invoices WHERE customer_id=$1 AND status='open' AND due_at < $2 LIMIT 1`, [customerId, now])).rows.length > 0;
  if (overdue) return 'past_due';
  const sub = (await q.query(`SELECT status FROM subscriptions WHERE customer_id=$1 AND status <> 'canceled' ORDER BY id DESC LIMIT 1`, [customerId])).rows[0];
  return sub?.status === 'trialing' ? 'trialing' : 'active';
}

export async function unsuspendCustomer(q: Queryable, customerId: number, actor: AuditActor, now: Date) {
  const status = await statusAfterSuspension(q, customerId, now);
  const c = (await q.query(`UPDATE customers SET status=$2, suspended_at=NULL, suspend_reason=NULL, suspended_by_dunning=FALSE
    WHERE id=$1 AND status='suspended' RETURNING id`, [customerId, status])).rows[0];
  if (!c) return false;
  await setCustomerReadOnly(q, customerId, false);
  await addEvent(q, customerId, 'unsuspended', t('Suspension lifted: the panel can be changed again'), {}, true, now);
  await audit(q, actor, 'customer.unsuspend', `customer:${customerId}`, { status });
  return true;
}
