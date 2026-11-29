import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runAlerts } from './services/alerts.js';
import { as, heartbeat, makeApp, makeCustomer, req, type Sess, type TestApp } from './test/helpers.js';

// Same signing as gsm-pro/tools/gsm-licence.mjs (signLicence): Ed25519 over "gsm-licence-1." + base64url(JSON payload).
function signLicence(key: KeyObject, kid: string, payload: unknown) {
  const p = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = sign(null, Buffer.from(`gsm-licence-1.${p}`, 'ascii'), key).toString('base64url');
  return JSON.stringify({ format: 'gsm-licence-1', kid, payload: p, signature }, null, 2) + '\n';
}

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const other = generateKeyPairSync('ed25519');
const raw = publicKey.export({ type: 'spki', format: 'der' }).subarray(12).toString('base64');

let t: TestApp;
let admin: Sess;
beforeAll(async () => {
  t = await makeApp({ cfg: { licencePublicKeys: { 'test-1': raw } } });
  admin = await as(t, 'admin');
});
afterAll(async () => { await t.app.close(); });

describe('licences', () => {
  it('creates an unsigned request in the gsm-pro payload format', async () => {
    const c = await makeCustomer(t);
    const r = await req(t, admin, 'POST', '/api/licences', { licensee: 'Yapi Hébergement SARL', customer_id: c.customer.id, max_servers: 3, months: 1 });
    expect(r.statusCode).toBe(201);
    const l = r.json();
    expect(l).toMatchObject({ licence_id: 'L-2026-0001', status: 'pending', edition: 'hebergeurs', has_file: false, features: ['resellers', 'white-label', 'provisioning'] });
    expect(Object.keys(l.request.payload)).toEqual(['v', 'id', 'licensee', 'edition', 'max_servers', 'features', 'issued_at', 'expires_at']);
    expect(l.request.payload).toMatchObject({ v: 1, id: 'L-2026-0001', licensee: 'Yapi Hébergement SARL', edition: 'hebergeurs', max_servers: 3 });
    expect(l.request.payload.expires_at).toBe('2026-12-29T10:00:30.000Z');
    expect(l.request.sign_command).toContain(`--id L-2026-0001`);
    expect(l.request.sign_command).toContain(`--expires 2026-12-29T10:00:30.000Z`);
    expect(JSON.stringify(l)).not.toMatch(/PRIVATE/);
    const dl = await req(t, admin, 'GET', `/api/licences/${l.id}/request`);
    expect(JSON.parse(dl.body).format).toBe('gsm-licence-request-1');
  });

  it('verifies the uploaded signed file, then serves it; revocation stops the download', async () => {
    const l = (await req(t, admin, 'POST', '/api/licences', { licensee: 'Hébergeur Test', max_servers: 5, months: 12, features: ['resellers'] })).json();
    const signed = (over: Record<string, unknown> = {}, key: KeyObject = privateKey, kid = 'test-1') =>
      signLicence(key, kid, { ...l.request.payload, issued_at: new Date().toISOString(), ...over });
    const up = (file: string) => req(t, admin, 'POST', `/api/licences/${l.id}/signed`, { licence_file: file });

    expect((await up(signed({}, other.privateKey))).json()).toMatchObject({ code: 'licence_invalid', error: 'Signature de la licence invalide' });
    expect((await up(signed({}, privateKey, 'unknown'))).json().code).toBe('licence_invalid');
    expect((await up(signed({ max_servers: 50 }))).json()).toMatchObject({ code: 'licence_mismatch' });
    expect((await up(signed({ id: 'L-2026-9999' }))).json().code).toBe('licence_mismatch');
    const tampered = JSON.parse(signed());
    tampered.payload = Buffer.from(JSON.stringify({ ...l.request.payload, max_servers: 500 })).toString('base64url');
    expect((await up(JSON.stringify(tampered))).json().code).toBe('licence_invalid');
    expect((await up('pas du json')).json().code).toBe('licence_invalid');

    const good = signed();
    const ok = await up(good);
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ status: 'active', kid: 'test-1', has_file: true });
    expect((await up(good)).statusCode).toBe(409);
    const file = await req(t, admin, 'GET', `/api/licences/${l.id}/file`);
    expect(file.body.trim()).toBe(good.trim());
    expect(file.headers['content-disposition']).toContain(`licence-${l.licence_id}.json`);

    expect((await req(t, admin, 'POST', `/api/licences/${l.id}/revoke`, { reason: 'Contrat résilié' })).json().status).toBe('revoked');
    expect((await req(t, admin, 'GET', `/api/licences/${l.id}/file`)).statusCode).toBe(409);
    expect((await req(t, admin, 'GET', '/api/licences?status=revoked')).json().total).toBe(1);
  });

  it('alerts on expiry within 30 days and on overuse reported by the panel', async () => {
    const c = await makeCustomer(t);
    const l = (await req(t, admin, 'POST', '/api/licences', { licensee: 'Bientôt Échue', customer_id: c.customer.id, max_servers: 1, months: 1 })).json();
    await req(t, admin, 'POST', `/api/licences/${l.id}/signed`, { licence_file: signLicence(privateKey, 'test-1', { ...l.request.payload, issued_at: new Date().toISOString() }) });
    await heartbeat(t, c.token, { panel_version: '0.2.1', licence: { id: l.licence_id, servers_used: 2 }, servers: [] });
    await runAlerts(t.ctx.db, t.clock.now);
    const alerts = (await req(t, admin, 'GET', '/api/alerts?status=open')).json().filter((a: any) => a.target === `licence:${l.id}`);
    expect(alerts.map((a: any) => a.kind).sort()).toEqual(['licence_expiry', 'licence_overuse']);
    expect((await req(t, admin, 'GET', `/api/licences/${l.id}`)).json().servers_reported).toBe(2);
    // Past the expiry: status expired.
    await runAlerts(t.ctx.db, new Date(t.clock.now.getTime() + 40 * 86_400_000));
    expect((await req(t, admin, 'GET', `/api/licences/${l.id}`)).json().status).toBe('expired');
  });
});
