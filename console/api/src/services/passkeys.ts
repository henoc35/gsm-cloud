/**
 * Passkeys (WebAuthn) of console staff: registration, discoverable sign-in, and use as second factor.
 * Same design as the GSM core: challenges kept server-side for 5 minutes, single use.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
  type AuthenticationResponseJSON, type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import type { Queryable } from '../db/index.js';
import { HttpError } from '../lib/http.js';
import { t } from '../lib/i18n.js';

export interface RelyingParty { id: string; origin: string; name: string; appKey: Buffer }
type Purpose = 'register' | 'login' | 'second_factor';

const CHALLENGE_TTL_SECONDS = 300;
const MAX_PASSKEYS = 20;
const ALGORITHMS = [-8, -7, -257];

export function relyingParty(publicUrl: string, appKey: Buffer): RelyingParty {
  const u = new URL(publicUrl);
  return { id: u.hostname, origin: u.origin, name: 'Console Navirack Cloud', appKey };
}

/** Opaque, stable WebAuthn user handle (never the numeric id). */
export function userHandle(rp: RelyingParty, staffId: number): Uint8Array<ArrayBuffer> {
  return new Uint8Array(createHmac('sha256', rp.appKey).update(`webauthn-staff:${staffId}`).digest());
}

async function storeChallenge(q: Queryable, challenge: string, purpose: Purpose, staffId: number | null) {
  await q.query(`DELETE FROM webauthn_challenges WHERE created_at < now() - ($1 || ' seconds')::interval`, [String(CHALLENGE_TTL_SECONDS)]);
  await q.query(`INSERT INTO webauthn_challenges (challenge, purpose, staff_id) VALUES ($1,$2,$3)`, [challenge, purpose, staffId]);
}

async function takeChallenge(q: Queryable, clientDataJSON: unknown, purpose: Purpose, staffId: number | null): Promise<string> {
  let challenge: unknown;
  try { challenge = JSON.parse(Buffer.from(String(clientDataJSON), 'base64url').toString('utf8')).challenge; } catch { challenge = null; }
  if (typeof challenge !== 'string' || !challenge) throw new HttpError(401, t('Passkey refused'), 'passkey_refused');
  const row = (await q.query(
    `DELETE FROM webauthn_challenges WHERE challenge=$1 RETURNING purpose, staff_id, created_at > now() - ($2 || ' seconds')::interval AS fresh`,
    [challenge, String(CHALLENGE_TTL_SECONDS)])).rows[0];
  if (!row || !row.fresh || row.purpose !== purpose || (staffId !== null && row.staff_id !== staffId)) throw new HttpError(401, t('Request expired: start again'), 'challenge_expired');
  return challenge;
}

export async function registrationOptions(q: Queryable, rp: RelyingParty, staff: { id: number; email: string; name: string }) {
  const existing = (await q.query(`SELECT credential_id, transports FROM passkeys WHERE staff_id=$1`, [staff.id])).rows;
  if (existing.length >= MAX_PASSKEYS) throw new HttpError(422, t('{MAX_PASSKEYS} passkeys at most', { MAX_PASSKEYS }));
  const options = await generateRegistrationOptions({
    rpName: rp.name, rpID: rp.id, userName: staff.email, userDisplayName: staff.name, userID: userHandle(rp, staff.id),
    attestationType: 'none', supportedAlgorithmIDs: ALGORITHMS, timeout: CHALLENGE_TTL_SECONDS * 1000,
    excludeCredentials: existing.map((c) => ({ id: c.credential_id, transports: c.transports ?? [] })),
    authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' },
  });
  await storeChallenge(q, options.challenge, 'register', staff.id);
  return options;
}

export async function registerPasskey(q: Queryable, rp: RelyingParty, staffId: number, name: string, response: RegistrationResponseJSON) {
  const expectedChallenge = await takeChallenge(q, response?.response?.clientDataJSON, 'register', staffId);
  let v;
  try {
    v = await verifyRegistrationResponse({ response, expectedChallenge, expectedOrigin: rp.origin, expectedRPID: rp.id, requireUserVerification: false, supportedAlgorithmIDs: ALGORITHMS });
  } catch { throw new HttpError(422, t('Passkey refused'), 'passkey_refused'); }
  if (!v.verified) throw new HttpError(422, t('Passkey refused'), 'passkey_refused');
  const info = v.registrationInfo;
  if ((await q.query(`SELECT 1 FROM passkeys WHERE credential_id=$1`, [info.credential.id])).rows.length) throw new HttpError(409, t('This passkey is already registered'));
  const count = Number((await q.query(`SELECT count(*)::int AS n FROM passkeys WHERE staff_id=$1`, [staffId])).rows[0].n);
  return (await q.query(
    `INSERT INTO passkeys (staff_id, credential_id, public_key, counter, transports, name, device_type, backed_up)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id, name, device_type, backed_up, created_at, last_used_at`,
    [staffId, info.credential.id, Buffer.from(info.credential.publicKey).toString('base64url'), info.credential.counter,
      info.credential.transports ?? response.response.transports ?? [], name.trim() || t('Passkey {value}', { value: count + 1 }), info.credentialDeviceType, info.credentialBackedUp])).rows[0];
}

export async function loginOptions(q: Queryable, rp: RelyingParty) {
  const options = await generateAuthenticationOptions({ rpID: rp.id, userVerification: 'required', timeout: CHALLENGE_TTL_SECONDS * 1000 });
  await storeChallenge(q, options.challenge, 'login', null);
  return options;
}

export async function secondFactorOptions(q: Queryable, rp: RelyingParty, staffId: number) {
  const creds = (await q.query(`SELECT credential_id, transports FROM passkeys WHERE staff_id=$1`, [staffId])).rows;
  if (!creds.length) throw new HttpError(422, t('No passkey registered for this account'));
  const options = await generateAuthenticationOptions({
    rpID: rp.id, userVerification: 'preferred', timeout: CHALLENGE_TTL_SECONDS * 1000,
    allowCredentials: creds.map((c) => ({ id: c.credential_id, transports: c.transports ?? [] })),
  });
  await storeChallenge(q, options.challenge, 'second_factor', staffId);
  return options;
}

/** Verifies an assertion; returns the staff row of the credential's owner. */
export async function verifyPasskey(q: Queryable, rp: RelyingParty, response: AuthenticationResponseJSON, purpose: 'login' | 'second_factor', expectStaffId: number | null) {
  const expectedChallenge = await takeChallenge(q, response?.response?.clientDataJSON, purpose, expectStaffId);
  const pk = (await q.query(`SELECT * FROM passkeys WHERE credential_id=$1`, [String(response?.id ?? '')])).rows[0];
  const staff = pk && (await q.query(`SELECT * FROM staff WHERE id=$1`, [pk.staff_id])).rows[0];
  if (!pk || !staff || staff.disabled || (expectStaffId !== null && staff.id !== expectStaffId)) throw new HttpError(401, t('Unknown passkey'), 'passkey_refused');
  if (response.response.userHandle) {
    const got = Buffer.from(response.response.userHandle, 'base64url');
    const want = Buffer.from(userHandle(rp, staff.id));
    if (got.length !== want.length || !timingSafeEqual(got, want)) throw new HttpError(401, t('Unknown passkey'), 'passkey_refused');
  }
  let v;
  try {
    v = await verifyAuthenticationResponse({
      response, expectedChallenge, expectedOrigin: rp.origin, expectedRPID: rp.id, requireUserVerification: purpose === 'login',
      credential: { id: pk.credential_id, publicKey: new Uint8Array(Buffer.from(pk.public_key, 'base64url')), counter: Number(pk.counter), transports: pk.transports ?? [] },
    });
  } catch { v = { verified: false } as const; }
  if (!v.verified) throw new HttpError(401, t('Passkey refused'), 'passkey_refused');
  await q.query(`UPDATE passkeys SET counter=$2, last_used_at=now() WHERE id=$1`, [pk.id, v.authenticationInfo.newCounter]);
  return { staff, passkey: { id: pk.id, name: pk.name } };
}
