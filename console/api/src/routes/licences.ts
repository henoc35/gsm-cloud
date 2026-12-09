import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../context.js';
import { audit } from '../lib/audit.js';
import { conflict, notFound, unprocessable } from '../lib/http.js';
import { limitOffset, listQuery, orderBy, page, Where } from '../lib/list.js';
import { addInterval } from '../services/billing.js';
import { buildRequest, DEFAULT_FEATURES, matchesRequest, payloadSchema, verifyLicenceFile } from '../services/licences.js';
import { id, PERM, staff } from './guard.js';
import { count, licenceView } from './views.js';
import { t } from '../lib/i18n.js';

const reason = z.string().trim().min(3, t('Give a reason (at least 3 characters)')).max(500);

export function registerLicences(app: FastifyInstance, ctx: Ctx) {
  const { db } = ctx;

  async function getLicence(lid: number) {
    const l = (await db.query(`SELECT * FROM licences WHERE id=$1`, [lid])).rows[0];
    if (!l) throw notFound(t('Licence'));
    return l;
  }

  app.get('/api/licences', async (req) => {
    staff(req);
    const q = listQuery.extend({ customer_id: z.coerce.number().int().positive().optional() }).parse(req.query);
    const w = new Where();
    if (q.q) w.add(`(licensee ILIKE ? OR licence_id ILIKE ?)`, `%${q.q}%`, `%${q.q}%`);
    if (q.status) w.add(`status = ?`, q.status);
    if (q.customer_id) w.add(`customer_id = ?`, q.customer_id);
    const base = `SELECT * FROM licences ${w.sql}`;
    const total = await count(db, base, w.params);
    const order = orderBy(q, { created_at: 'created_at', expires_at: 'expires_at', licensee: 'licensee', status: 'status' }, 'created_at');
    return page((await db.query(`${base} ${order} ${limitOffset(q, w)}`, w.params)).rows.map(licenceView), total, q);
  });

  app.get('/api/licences/:id', async (req) => {
    staff(req);
    const l = await getLicence(id(req));
    return { ...licenceView(l), request: JSON.parse(l.request_json) };
  });

  app.post('/api/licences', async (req, reply) => {
    const a = staff(req, PERM.licences);
    const b = z.object({
      licensee: z.string().trim().min(2).max(200),
      customer_id: z.number().int().positive().nullable().optional(),
      max_servers: z.number().int().min(1).max(100_000),
      features: z.array(z.string().regex(/^[a-z][a-z0-9_.-]{0,40}$/)).max(64).default(DEFAULT_FEATURES).transform((f) => [...new Set(f)]),
      months: z.number().int().min(1).max(36),
    }).parse(req.body);
    if (b.customer_id && !(await db.query(`SELECT 1 FROM customers WHERE id=$1`, [b.customer_id])).rows.length) throw notFound(t('Customer'));
    const now = ctx.now();
    let expires = now;
    for (let i = 0; i < b.months; i++) expires = addInterval(expires, 'month', now.getUTCDate());
    const l = await db.tx(async (q) => {
      const n = (await q.query(`INSERT INTO invoice_sequences (prefix, year, last) VALUES ('LIC', $1, 1) ON CONFLICT (prefix, year) DO UPDATE SET last=invoice_sequences.last+1 RETURNING last`, [now.getUTCFullYear()])).rows[0].last;
      const licenceId = `L-${now.getUTCFullYear()}-${String(n).padStart(4, '0')}`;
      const request = buildRequest({ id: licenceId, licensee: b.licensee, max_servers: b.max_servers, features: b.features, issued_at: now, expires_at: expires });
      const r = (await q.query(`INSERT INTO licences (licence_id, licensee, customer_id, max_servers, features, months, request_json, expires_at, status, created_by, created_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'pending',$9,$10) RETURNING *`,
        [licenceId, b.licensee, b.customer_id ?? null, b.max_servers, b.features, b.months, JSON.stringify(request, null, 2), expires, a.id, now])).rows[0];
      await audit(q, a, 'licence.request', `licence:${r.id}`, { licence_id: licenceId, licensee: b.licensee, max_servers: b.max_servers, months: b.months });
      return r;
    });
    return reply.code(201).send({ ...licenceView(l), request: JSON.parse(l.request_json) });
  });

  app.get('/api/licences/:id/request', async (req, reply) => {
    staff(req, PERM.licences);
    const l = await getLicence(id(req));
    return reply.header('content-type', 'application/json; charset=utf-8').header('content-disposition', `attachment; filename="demande-${l.licence_id}.json"`).send(l.request_json + '\n');
  });

  app.post('/api/licences/:id/signed', async (req) => {
    const a = staff(req, PERM.licences);
    const lid = id(req);
    const b = z.object({ licence_file: z.string().min(1).max(16 * 1024) }).parse(req.body);
    const l = await getLicence(lid);
    if (l.status !== 'pending') throw conflict(l.status === 'revoked' ? t('Licence revoked') : t('The signed file of this licence is already uploaded'), 'invalid_status');
    const v = verifyLicenceFile(b.licence_file, ctx.cfg.licencePublicKeys);
    if (!v.ok) {
      await audit(db, a, 'licence.upload_refused', `licence:${lid}`, { error: v.error });
      throw unprocessable(v.error, 'licence_invalid');
    }
    const requested = payloadSchema.parse(JSON.parse(l.request_json).payload);
    const mismatch = matchesRequest(v.payload, requested);
    if (mismatch) {
      await audit(db, a, 'licence.upload_refused', `licence:${lid}`, { error: mismatch });
      throw unprocessable(mismatch, 'licence_mismatch');
    }
    const now = ctx.now();
    const status = Date.parse(v.payload.expires_at) <= now.getTime() ? 'expired' : 'active';
    const r = await db.tx(async (q) => {
      const row = (await q.query(`UPDATE licences SET signed_file=$2, kid=$3, issued_at=$4, expires_at=$5, status=$6 WHERE id=$1 RETURNING *`,
        [lid, b.licence_file.trim(), v.kid, v.payload.issued_at, v.payload.expires_at, status])).rows[0];
      await audit(q, a, 'licence.signed_uploaded', `licence:${lid}`, { kid: v.kid, expires_at: v.payload.expires_at });
      return row;
    });
    return licenceView(r);
  });

  app.get('/api/licences/:id/file', async (req, reply) => {
    const a = staff(req, PERM.licences);
    const l = await getLicence(id(req));
    if (!l.signed_file) throw notFound(t('Signed file'));
    if (l.status === 'revoked') throw conflict(t('Licence revoked: the file is no longer delivered'), 'licence_revoked');
    await audit(db, a, 'licence.download', `licence:${l.id}`);
    return reply.header('content-type', 'application/json; charset=utf-8').header('content-disposition', `attachment; filename="licence-${l.licence_id}.json"`).send(l.signed_file + '\n');
  });

  app.post('/api/licences/:id/revoke', async (req) => {
    const a = staff(req, PERM.licences);
    const lid = id(req);
    const b = z.object({ reason }).parse(req.body);
    const l = await getLicence(lid);
    if (l.status === 'revoked') throw conflict(t('Licence already revoked'), 'invalid_status');
    const r = await db.tx(async (q) => {
      const row = (await q.query(`UPDATE licences SET status='revoked', revoked_at=$2, revoke_reason=$3 WHERE id=$1 RETURNING *`, [lid, ctx.now(), b.reason])).rows[0];
      await q.query(`UPDATE alerts SET resolved_at=$2 WHERE kind IN ('licence_expiry','licence_overuse') AND target=$1 AND resolved_at IS NULL`, [`licence:${lid}`, ctx.now()]);
      await audit(q, a, 'licence.revoke', `licence:${lid}`, { reason: b.reason });
      return row;
    });
    return licenceView(r);
  });
}
