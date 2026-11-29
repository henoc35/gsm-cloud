import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { codeFrom, cookieOf, createStaff, login, makeApp, nextIp, req, totpNow, type TestApp } from './test/helpers.js';
import { totp, currentStep } from './lib/crypto.js';

let t: TestApp;
beforeAll(async () => { t = await makeApp(); });
afterAll(async () => { await t.app.close(); });

const post = (url: string, payload: unknown, o: { ip: string; cookie?: string | null; csrf?: string }) =>
  t.app.inject({ method: 'POST', url, payload: payload as any, remoteAddress: o.ip, cookies: o.cookie ? { gsmc_session: o.cookie } : undefined, headers: o.csrf ? { 'x-csrf': o.csrf } : undefined });

describe('staff sign-in', () => {
  it('answers 204 whether or not the address exists, and only mails known staff', async () => {
    const s = await createStaff(t, 'admin');
    const before = t.mailer.sent.length;
    expect((await post('/api/auth/login/start', { email: 'nobody@staff.test' }, { ip: nextIp() })).statusCode).toBe(204);
    expect(t.mailer.sent.length).toBe(before);
    expect((await post('/api/auth/login/start', { email: s.email }, { ip: nextIp() })).statusCode).toBe(204);
    expect(t.mailer.sent.length).toBe(before + 1);
    expect(t.mailer.last(s.email)!.text).toMatch(/\d{6}/);
  });

  it('requires the second factor: the pre-session opens nothing', async () => {
    const s = await createStaff(t, 'owner');
    const ip = nextIp();
    await post('/api/auth/login/start', { email: s.email }, { ip });
    const v = await post('/api/auth/login/verify', { email: s.email, code: codeFrom(t.mailer, s.email) }, { ip });
    expect(v.statusCode).toBe(200);
    expect(v.json()).toMatchObject({ mfa: 'totp', methods: ['totp'], enrol_required: false });
    const pre = cookieOf(v)!;
    const me = await t.app.inject({ method: 'GET', url: '/api/auth/me', cookies: { gsmc_session: pre }, remoteAddress: ip });
    expect(me.json().stage).toBe('mfa');
    const blocked = await t.app.inject({ method: 'GET', url: '/api/customers', cookies: { gsmc_session: pre }, remoteAddress: ip });
    expect(blocked.statusCode).toBe(401);
    expect(blocked.json().code).toBe('mfa_required');
    const ok = await post('/api/auth/login/totp', { code: totpNow(t, s.secret) }, { ip, cookie: pre, csrf: v.json().csrf });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ stage: 'full', staff: { email: s.email, role: 'owner', mfa: { totp: true, passkeys: 0 } } });
    const full = cookieOf(ok)!;
    // Session rotation: the pre-session token is gone.
    expect(full).not.toBe(pre);
    expect((await t.app.inject({ method: 'GET', url: '/api/auth/me', cookies: { gsmc_session: pre }, remoteAddress: ip })).statusCode).toBe(401);
    expect((await t.app.inject({ method: 'GET', url: '/api/customers', cookies: { gsmc_session: full }, remoteAddress: ip })).statusCode).toBe(200);
  });

  it('sets a secure, HttpOnly, SameSite=Strict cookie', async () => {
    const s = await createStaff(t, 'readonly');
    const ip = nextIp();
    await post('/api/auth/login/start', { email: s.email }, { ip });
    const v = await post('/api/auth/login/verify', { email: s.email, code: codeFrom(t.mailer, s.email) }, { ip });
    const raw = String(v.headers['set-cookie']);
    expect(raw).toMatch(/gsmc_session=/);
    expect(raw).toMatch(/HttpOnly/);
    expect(raw).toMatch(/SameSite=Strict/);
    expect(raw).toMatch(/Secure/);
  });

  it('forces enrolment at first sign-in, then rotates to a full session', async () => {
    const s = await createStaff(t, 'support', { totp: false });
    const ip = nextIp();
    await post('/api/auth/login/start', { email: s.email }, { ip });
    const v = await post('/api/auth/login/verify', { email: s.email, code: codeFrom(t.mailer, s.email) }, { ip });
    expect(v.json()).toMatchObject({ mfa: null, methods: [], enrol_required: true });
    const pre = cookieOf(v)!;
    const csrf = v.json().csrf;
    const blocked = await t.app.inject({ method: 'GET', url: '/api/dashboard', cookies: { gsmc_session: pre }, remoteAddress: ip });
    expect(blocked.json().code).toBe('mfa_enrolment_required');
    const setup = await post('/api/auth/totp/setup', {}, { ip, cookie: pre, csrf });
    expect(setup.statusCode).toBe(200);
    expect(setup.json().otpauth_url).toMatch(/^otpauth:\/\/totp\//);
    const bad = await post('/api/auth/totp/enable', { code: '000000' === totpNow(t, setup.json().secret) ? '111111' : '000000' }, { ip, cookie: pre, csrf });
    expect(bad.statusCode).toBe(422);
    const en = await post('/api/auth/totp/enable', { code: totpNow(t, setup.json().secret) }, { ip, cookie: pre, csrf });
    expect(en.statusCode).toBe(200);
    expect(en.json().stage).toBe('full');
    const full = cookieOf(en)!;
    expect(full).not.toBe(pre);
    expect((await t.app.inject({ method: 'GET', url: '/api/dashboard', cookies: { gsmc_session: full }, remoteAddress: ip })).statusCode).toBe(200);
    expect(t.mailer.last(s.email)!.subject).toMatch(/second facteur/);
  });

  it('invalidates a code after 5 wrong attempts', async () => {
    const s = await createStaff(t, 'admin');
    const ip = nextIp();
    await post('/api/auth/login/start', { email: s.email }, { ip });
    const good = codeFrom(t.mailer, s.email);
    const wrong = good === '123456' ? '654321' : '123456';
    for (let i = 0; i < 5; i++) expect((await post('/api/auth/login/verify', { email: s.email, code: wrong }, { ip })).statusCode).toBe(401);
    const r = await post('/api/auth/login/verify', { email: s.email, code: good }, { ip });
    expect(r.statusCode).toBe(401);
    expect(r.json().code).toBe('invalid_code');
  });

  it('throttles code requests per address', async () => {
    const s = await createStaff(t, 'admin');
    expect((await post('/api/auth/login/start', { email: s.email }, { ip: nextIp() })).statusCode).toBe(204);
    const again = await post('/api/auth/login/start', { email: s.email }, { ip: nextIp() });
    expect(again.statusCode).toBe(429);
    expect(again.json().code).toBe('rate_limited');
    // Unknown addresses are limited the same way (no account enumeration).
    expect((await post('/api/auth/login/start', { email: 'ghost@staff.test' }, { ip: nextIp() })).statusCode).toBe(204);
    expect((await post('/api/auth/login/start', { email: 'ghost@staff.test' }, { ip: nextIp() })).statusCode).toBe(429);
  });

  it('ends the pre-session after 5 wrong TOTP codes', async () => {
    const s = await createStaff(t, 'finance');
    const ip = nextIp();
    await post('/api/auth/login/start', { email: s.email }, { ip });
    const v = await post('/api/auth/login/verify', { email: s.email, code: codeFrom(t.mailer, s.email) }, { ip });
    const pre = cookieOf(v)!;
    const step = currentStep(t.clock.now.getTime());
    const valid = new Set([-1, 0, 1].map((o) => totp(s.secret, step + o)));
    let wrong = '000000'; for (let i = 0; valid.has(wrong); i++) wrong = String(i).padStart(6, '0');
    for (let i = 0; i < 4; i++) expect((await post('/api/auth/login/totp', { code: wrong }, { ip, cookie: pre, csrf: v.json().csrf })).json().code).toBe('invalid_second_factor');
    const locked = await post('/api/auth/login/totp', { code: wrong }, { ip, cookie: pre, csrf: v.json().csrf });
    expect(locked.json().code).toBe('mfa_locked');
    expect((await post('/api/auth/login/totp', { code: totpNow(t, s.secret) }, { ip, cookie: pre, csrf: v.json().csrf })).statusCode).toBe(401);
  });

  it('refuses a replayed TOTP code', async () => {
    const s = await createStaff(t, 'admin');
    const first = await login(t, s);
    expect(first.csrf).toBeTruthy();
    t.clock.advance(-30_000); // same step as the code just used
    const ip = nextIp();
    t.mailer.sent = [];
    await t.ctx.db.query(`DELETE FROM auth_throttle WHERE kind='code_addr'`);
    await post('/api/auth/login/start', { email: s.email }, { ip });
    const v = await post('/api/auth/login/verify', { email: s.email, code: codeFrom(t.mailer, s.email) }, { ip });
    const r = await post('/api/auth/login/totp', { code: totpNow(t, s.secret) }, { ip, cookie: cookieOf(v), csrf: v.json().csrf });
    expect(r.statusCode).toBe(401);
    t.clock.advance(30_000);
  });
});

describe('CSRF and session', () => {
  it('refuses a write without or with a wrong X-CSRF header', async () => {
    const s = await login(t, await createStaff(t, 'owner'));
    const noHeader = await t.app.inject({ method: 'POST', url: '/api/plans', cookies: { gsmc_session: s.cookie }, payload: {}, remoteAddress: s.ip });
    expect(noHeader.statusCode).toBe(403);
    expect(noHeader.json().code).toBe('csrf_failed');
    const wrong = await t.app.inject({ method: 'POST', url: '/api/plans', cookies: { gsmc_session: s.cookie }, headers: { 'x-csrf': 'nope' }, payload: {}, remoteAddress: s.ip });
    expect(wrong.json().code).toBe('csrf_failed');
    const right = await req(t, s, 'POST', '/api/plans', {});
    expect(right.statusCode).toBe(422); // passes CSRF, fails validation
  });

  it('logs out', async () => {
    const s = await login(t, await createStaff(t, 'support'));
    expect((await req(t, s, 'POST', '/api/auth/logout')).statusCode).toBe(204);
    expect((await req(t, s, 'GET', '/api/auth/me')).statusCode).toBe(401);
  });

  it('ends sessions when the owner changes a role', async () => {
    const owner = await login(t, await createStaff(t, 'owner'));
    const m = await createStaff(t, 'admin');
    const ms = await login(t, m);
    expect((await req(t, owner, 'PATCH', `/api/staff/${m.id}`, { role: 'readonly' })).statusCode).toBe(200);
    expect((await req(t, ms, 'GET', '/api/auth/me')).statusCode).toBe(401);
  });
});

describe('second factor management', () => {
  it('cannot disable TOTP without another factor', async () => {
    const s = await login(t, await createStaff(t, 'admin'));
    const r = await req(t, s, 'POST', '/api/auth/totp/disable', { code: totpNow(t, s.secret) });
    expect(r.statusCode).toBe(422);
    expect(r.json().code).toBe('last_factor');
  });

  it('offers passkey options and rejects a forged assertion', async () => {
    const opts = await post('/api/auth/passkey/options', {}, { ip: nextIp() });
    expect(opts.statusCode).toBe(200);
    expect(opts.json().challenge).toBeTruthy();
    const clientDataJSON = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: opts.json().challenge, origin: 'https://console.test' })).toString('base64url');
    const forged = await post('/api/auth/passkey/verify', { response: { id: 'abc', rawId: 'abc', type: 'public-key', response: { clientDataJSON, authenticatorData: 'AA', signature: 'AA' } } }, { ip: nextIp() });
    expect(forged.statusCode).toBe(401);
    const s = await login(t, await createStaff(t, 'admin'));
    const reg = await req(t, s, 'POST', '/api/auth/passkeys/register/options', {});
    expect(reg.statusCode).toBe(200);
    expect(reg.json().rp.id).toBe('console.test');
    expect(reg.json().authenticatorSelection.residentKey).toBe('required');
  });

  it('as second factor, passkey options need a registered passkey', async () => {
    const s = await createStaff(t, 'admin');
    const ip = nextIp();
    await post('/api/auth/login/start', { email: s.email }, { ip });
    const v = await post('/api/auth/login/verify', { email: s.email, code: codeFrom(t.mailer, s.email) }, { ip });
    const r = await post('/api/auth/passkey/options', {}, { ip, cookie: cookieOf(v), csrf: v.json().csrf });
    expect(r.statusCode).toBe(422);
  });
});

describe('logs never carry secrets', () => {
  it('audits sign-in without the code', async () => {
    const rows = (await t.ctx.db.query(`SELECT details::text AS d FROM audit_log WHERE action LIKE 'auth.%'`)).rows;
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(r.d).not.toMatch(/"code"\s*:\s*"\d{6}"/);
  });
});
