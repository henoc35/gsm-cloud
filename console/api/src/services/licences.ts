/**
 * Licences of the "Hébergeurs" edition. The console prepares an unsigned request whose payload is exactly the
 * one gsm-pro's tools/gsm-licence.mjs signs (LicencePayload of the core's apps/api/src/extensions/licence.ts):
 *   { v: 1, id, licensee, edition, max_servers, features, issued_at, expires_at }
 * The signed file is { format: "gsm-licence-1", kid, payload: base64url(JSON), signature: base64url(Ed25519) };
 * the signature covers the ASCII bytes "gsm-licence-1." followed by the payload string. The console only verifies,
 * with the public keys of LICENCE_PUBLIC_KEYS; the private key never comes near it.
 */
import { createPublicKey, verify, type KeyObject } from 'node:crypto';
import { z } from 'zod';

export const LICENCE_FORMAT = 'gsm-licence-1';
export const REQUEST_FORMAT = 'gsm-licence-request-1';
export const DEFAULT_FEATURES = ['resellers', 'white-label', 'provisioning'];
const MAX_SIZE = 16 * 1024;
const DAY = 86_400_000;

export const payloadSchema = z.object({
  v: z.literal(1),
  id: z.string().min(1).max(80),
  licensee: z.string().min(1).max(200),
  edition: z.string().regex(/^[a-z][a-z0-9-]{1,30}$/),
  max_servers: z.number().int().min(1).max(100_000),
  features: z.array(z.string().regex(/^[a-z][a-z0-9_.-]{0,40}$/)).max(64),
  issued_at: z.iso.datetime({ offset: true }),
  expires_at: z.iso.datetime({ offset: true }),
});
export type LicencePayload = z.infer<typeof payloadSchema>;

const fileSchema = z.object({
  format: z.literal(LICENCE_FORMAT),
  kid: z.string().regex(/^[A-Za-z0-9._-]{1,64}$/),
  payload: z.string().regex(/^[A-Za-z0-9_-]+$/).max(MAX_SIZE),
  signature: z.string().regex(/^[A-Za-z0-9_-]+$/).max(200),
});

function toKey(k: string): KeyObject {
  if (k.includes('BEGIN PUBLIC KEY')) return createPublicKey(k);
  const raw = Buffer.from(k, 'base64');
  if (raw.length !== 32) throw new Error('bad raw key');
  return createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), raw]), format: 'der', type: 'spki' });
}

export type VerifyResult = { ok: true; payload: LicencePayload; kid: string } | { ok: false; error: string };

/** Same checks as the panel (core licence.ts), errors in French. Never throws. */
export function verifyLicenceFile(text: string, keys: Record<string, string>): VerifyResult {
  if (typeof text !== 'string' || !text.trim()) return { ok: false, error: 'Fichier de licence vide' };
  if (Buffer.byteLength(text) > MAX_SIZE) return { ok: false, error: 'Fichier de licence trop volumineux' };
  let file: z.infer<typeof fileSchema>;
  try {
    const f = fileSchema.safeParse(JSON.parse(text));
    if (!f.success) return { ok: false, error: 'Fichier de licence illisible (format inattendu)' };
    file = f.data;
  } catch { return { ok: false, error: 'Fichier de licence illisible (JSON invalide)' }; }
  const key = Object.prototype.hasOwnProperty.call(keys, file.kid) ? keys[file.kid] : undefined;
  if (!key) return { ok: false, error: 'Licence signée par une clé inconnue de la console (LICENCE_PUBLIC_KEYS)' };
  let good = false;
  try { good = verify(null, Buffer.from(`${LICENCE_FORMAT}.${file.payload}`, 'ascii'), toKey(key), Buffer.from(file.signature, 'base64url')); } catch { good = false; }
  if (!good) return { ok: false, error: 'Signature de la licence invalide' };
  try {
    const p = payloadSchema.safeParse(JSON.parse(Buffer.from(file.payload, 'base64url').toString('utf8')));
    if (!p.success) return { ok: false, error: 'Contenu de la licence invalide' };
    if (Date.parse(p.data.expires_at) <= Date.parse(p.data.issued_at)) return { ok: false, error: 'Licence incohérente (échéance antérieure à l\'émission)' };
    return { ok: true, payload: p.data, kid: file.kid };
  } catch { return { ok: false, error: 'Contenu de la licence invalide' }; }
}

const sh = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/** Unsigned request handed to the offline signer, with the matching gsm-licence.mjs command line. */
export function buildRequest(p: { id: string; licensee: string; max_servers: number; features: string[]; issued_at: Date; expires_at: Date }) {
  const payload: LicencePayload = {
    v: 1, id: p.id, licensee: p.licensee, edition: 'hebergeurs', max_servers: p.max_servers, features: p.features,
    issued_at: p.issued_at.toISOString(), expires_at: p.expires_at.toISOString(),
  };
  return {
    format: REQUEST_FORMAT,
    payload,
    note: 'Demande NON signée. Signez-la hors ligne avec gsm-pro/tools/gsm-licence.mjs (la date d\'émission sera celle de la signature), puis déposez le fichier signé dans la console.',
    sign_command: `node tools/gsm-licence.mjs sign --key <kid>.private.pem --kid <kid> --licensee ${sh(p.licensee)} --max-servers ${p.max_servers} `
      + `--expires ${payload.expires_at} --features ${p.features.join(',')} --edition hebergeurs --id ${p.id} --out licence-${p.id}.json`,
  };
}

/** The signed payload must be the one requested (the signer sets issued_at itself; expiry within one day). */
export function matchesRequest(signed: LicencePayload, requested: LicencePayload): string | null {
  if (signed.id !== requested.id) return `Ce fichier est la licence ${signed.id}, pas ${requested.id}`;
  if (signed.licensee !== requested.licensee) return 'Le titulaire ne correspond pas à la demande';
  if (signed.edition !== requested.edition) return 'L\'édition ne correspond pas à la demande';
  if (signed.max_servers !== requested.max_servers) return 'Le nombre de serveurs ne correspond pas à la demande';
  const a = [...signed.features].sort().join(','), b = [...requested.features].sort().join(',');
  if (a !== b) return 'Les fonctions ne correspondent pas à la demande';
  if (Math.abs(Date.parse(signed.expires_at) - Date.parse(requested.expires_at)) > DAY) return 'L\'échéance ne correspond pas à la demande';
  return null;
}
