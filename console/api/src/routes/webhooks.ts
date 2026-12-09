import type { FastifyInstance } from 'fastify';
import type { Ctx } from '../context.js';
import { audit } from '../lib/audit.js';
import { HttpError, notFound } from '../lib/http.js';
import { ProviderError, type ProviderName } from '../providers/types.js';
import { applyProviderEvent } from '../services/billing.js';
import { t } from '../lib/i18n.js';

const NAMES = ['polar', 'paddle', 'paystack', 'cinetpay', 'fake'];

/**
 * Provider webhooks: no session, no CSRF. The raw body is kept as received (signatures cover the exact bytes).
 * Idempotent by (provider, event id): a delivery seen before answers 200 without effect.
 */
export async function registerWebhooks(app: FastifyInstance, ctx: Ctx) {
  await app.register(async (sub) => {
    sub.removeAllContentTypeParsers();
    sub.addContentTypeParser('*', { parseAs: 'buffer', bodyLimit: 256 * 1024 }, (_req, body, done) => done(null, body));

    const providerOf = (name: string) => {
      const p = NAMES.includes(name) ? ctx.providers[name as ProviderName] : undefined;
      if (!p || !p.configured()) throw notFound(t('Provider'));
      return p;
    };

    // CinetPay checks that the notification URL answers GET.
    sub.get('/api/webhooks/:provider', async (req) => {
      providerOf((req.params as any).provider);
      return { ok: true };
    });

    sub.post('/api/webhooks/:provider', async (req) => {
      const name = String((req.params as any).provider);
      const provider = providerOf(name);
      const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const input = { headers: req.headers as Record<string, string | string[] | undefined>, rawBody, now: ctx.now() };
      if (!provider.verifyWebhook(input)) {
        await audit(ctx.db, { system: `webhook:${name}`, ip: req.ip }, 'webhook.rejected', null, { reason: 'signature' });
        throw new HttpError(401, t('Invalid signature'), 'invalid_signature');
      }
      let parsed;
      try { parsed = await provider.parseWebhook(input); } catch (e) {
        // Provider API down (CinetPay check): 503 so that the provider retries later.
        if (e instanceof ProviderError) throw new HttpError(503, e.message, 'provider_unavailable');
        throw new HttpError(400, t('Unreadable notification'), 'bad_payload');
      }
      if (!parsed.event_id) throw new HttpError(400, t('Notification without an id'), 'bad_payload');
      return ctx.db.tx(async (q) => {
        const fresh = (await q.query(`INSERT INTO webhook_events (provider, event_id, type, received_at) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING event_id`,
          [name, parsed.event_id.slice(0, 200), parsed.type.slice(0, 100), input.now])).rows[0];
        if (!fresh) return { ok: true, duplicate: true };
        for (const ev of parsed.events) await applyProviderEvent(q, name, ev, input.now);
        await audit(q, { system: `webhook:${name}`, ip: req.ip }, 'webhook.received', null, { type: parsed.type, event_id: parsed.event_id, events: parsed.events.length });
        return { ok: true, duplicate: false };
      });
    });
  });
}
