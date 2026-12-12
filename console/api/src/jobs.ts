import type { FastifyBaseLogger } from 'fastify';
import type { Ctx } from './context.js';
import { runAlerts } from './services/alerts.js';
import { runBilling } from './services/billing.js';

/**
 * Background jobs of the console process. Billing runs every hour (it is idempotent: renewals are keyed by period
 * and attempts by their due time, so the "daily" schedule is honoured whatever the run frequency); alerts every
 * 5 minutes; expired sessions, codes and challenges are purged.
 */
export function startJobs(ctx: Ctx, log: FastifyBaseLogger) {
  let running = false;
  const guard = (name: string, fn: () => Promise<unknown>) => async () => {
    if (running) return;
    running = true;
    try { await fn(); } catch (e) { log.error({ job: name, type: (e as Error)?.name }, 'job failed'); } finally { running = false; }
  };
  const alerts = guard('alerts', async () => {
    await runAlerts(ctx.db, ctx.now());
    await ctx.db.query(`DELETE FROM staff_sessions WHERE expires_at < now()`);
    await ctx.db.query(`DELETE FROM login_codes WHERE created_at < now() - interval '1 day'`);
    await ctx.db.query(`DELETE FROM webauthn_challenges WHERE created_at < now() - interval '1 hour'`);
    await ctx.db.query(`DELETE FROM auth_throttle WHERE at < now() - interval '1 day'`);
    await ctx.db.query(`DELETE FROM customer_sessions WHERE expires_at < now()`);
    await ctx.db.query(`DELETE FROM customer_login_codes WHERE created_at < now() - interval '1 day'`);
    await ctx.db.query(`DELETE FROM server_samples WHERE at < now() - interval '7 days'`);
    await ctx.db.query(`DELETE FROM impersonation_tokens WHERE expires_at < now() - interval '30 days'`);
  });
  const billing = guard('billing', async () => {
    const r = await runBilling(ctx);
    if (r.renewed || r.attempts || r.suspended || r.canceled) log.info({ job: 'billing', ...r }, 'billing run');
  });
  const t1 = setInterval(alerts, 5 * 60_000);
  const t2 = setInterval(billing, 60 * 60_000);
  t1.unref(); t2.unref();
  setTimeout(() => { void alerts().then(billing); }, 5_000).unref();
  return () => { clearInterval(t1); clearInterval(t2); };
}
