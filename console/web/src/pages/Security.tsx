import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { browserSupportsWebAuthn, startRegistration } from '@simplewebauthn/browser';
import { CheckCircle2, KeyRound, LogOut, ShieldAlert, Smartphone } from 'lucide-react';
import { ApiError, del, get, items, post, queryClient, setCsrf } from '../api';
import { useMe } from '../auth';
import { CopyButton, ErrorBox, PageHeader, useToast, When } from '../components/ui';
import { CodeInput, passkeyError } from './Login';
import { encode } from 'uqr';
import { t } from '../i18n';

/** QR code drawn in the browser from the otpauth:// URI (the API returns the URI, not an image; nothing leaves the page). */
function QrCode({ text, label }: { text: string; label: string }) {
  const { data, size } = encode(text, { ecc: 'M', border: 2 });
  let d = '';
  data.forEach((row, y) => row.forEach((on, x) => { if (on) d += `M${x},${y}h1v1h-1z`; }));
  return (
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} className="h-44 w-44 rounded border border-stone-200 bg-white" shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#fff" /><path d={d} fill="#000" />
    </svg>
  );
}

/** Answer of POST /api/auth/totp/setup: `{secret, otpauth_url}` (an optional `qr` data URL is used if ever sent). */
type TotpSetup = { secret?: string; otpauth_url?: string; uri?: string; qr?: string; qr_data_url?: string };
type PasskeyRow = { id: string | number; name: string; created_at?: string; last_used_at?: string | null };

const refreshMe = () => queryClient.invalidateQueries({ queryKey: ['me'] });

function TotpCard({ forced }: { forced?: boolean }) {
  const me = useMe();
  const toast = useToast();
  const [setup, setSetup] = useState<TotpSetup | null>(null);
  const [code, setCode] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const start = useMutation({ mutationFn: () => post<TotpSetup>('/auth/totp/setup'), onSuccess: (r) => { setSetup(r); setCode(''); } });
  const enable = useMutation({
    mutationFn: () => post('/auth/totp/enable', { code }),
    onSuccess: () => { toast(t('Authenticator app turned on')); setSetup(null); refreshMe(); },
  });
  const disable = useMutation({
    mutationFn: () => post('/auth/totp/disable', { code: disableCode }),
    onSuccess: () => { toast(t('Authenticator app turned off')); setDisableCode(''); refreshMe(); },
  });
  const qr = setup?.qr_data_url ?? setup?.qr;
  const uri = setup?.otpauth_url ?? setup?.uri;
  return (
    <section className="card p-5" aria-labelledby="totp-title">
      <h2 id="totp-title" className="mb-1 flex items-center gap-2 font-semibold"><Smartphone className="h-4 w-4 text-stone-500" aria-hidden />Application d'authentification (TOTP)</h2>
      {me.mfa.totp ? (
        <>
          <p className="mb-3 flex items-center gap-1.5 text-sm text-emerald-800"><CheckCircle2 className="h-4 w-4" aria-hidden />{t('On.')}</p>
          {me.mfa.passkeys > 0 ? (
            <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); disable.mutate(); }}>
              <div className="w-44"><CodeInput id="totp-off" label={t('Current code to turn off')} value={disableCode} onChange={setDisableCode} /></div>
              <button className="btn-danger" disabled={disable.isPending || disableCode.length !== 6}>{t('Turn off')}</button>
            </form>
          ) : <p className="text-xs text-stone-500">{t('Add a passkey before you can turn off the app: a second factor is still required.')}</p>}
          <div className="mt-2"><ErrorBox error={disable.error} /></div>
        </>
      ) : !setup ? (
        <>
          <p className="mb-3 text-sm text-stone-600">{t('Aegis, Google Authenticator, Microsoft Authenticator, 1Password… A 6-digit code will be asked at each sign-in.')}</p>
          <button className={forced ? 'btn-primary' : 'btn-ghost'} onClick={() => start.mutate()} disabled={start.isPending}>{start.isPending ? t('Preparing…') : t('Set up the app')}</button>
          <div className="mt-2"><ErrorBox error={start.error} /></div>
        </>
      ) : (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); enable.mutate(); }}>
          <p className="text-sm text-stone-600">{t('1. Scan this QR code with your app.')}</p>
          {qr && /^data:image\//.test(qr) ? <img src={qr} alt={t('Setup QR code')} className="h-44 w-44 rounded border border-stone-200 bg-white p-1" />
            : uri ? <QrCode text={uri} label={t('Setup QR code')} />
            : <p className="text-sm text-amber-800">{t('The API did not provide an otpauth address: enter the key below.')}</p>}
          {setup.secret && <div className="flex flex-wrap items-center gap-2 text-xs text-stone-600">{t('Key to type:')}{' '}<code className="rounded bg-stone-100 px-1.5 py-0.5 font-mono">{setup.secret}</code><CopyButton text={setup.secret} /></div>}
          <div className="w-44"><CodeInput id="totp-on" label={t('2. 6-digit code shown')} value={code} onChange={setCode} autoFocus /></div>
          <ErrorBox error={enable.error} />
          <div className="flex gap-2">
            <button className="btn-primary" disabled={enable.isPending || code.length !== 6}>{enable.isPending ? t('Checking…') : t('Turn on')}</button>
            <button type="button" className="btn-ghost" onClick={() => setSetup(null)}>{t('Cancel')}</button>
          </div>
        </form>
      )}
    </section>
  );
}

function PasskeysCard({ forced }: { forced?: boolean }) {
  const me = useMe();
  const toast = useToast();
  const supported = browserSupportsWebAuthn();
  const [name, setName] = useState('');
  // Not in CONTRACT.md: GET /api/auth/passkeys (list). Without it only the count from /auth/me is shown.
  const list = useQuery({
    queryKey: ['passkeys'], queryFn: () => get<PasskeyRow[] | { items: PasskeyRow[] }>('/auth/passkeys'), enabled: !forced, retry: false,
  });
  const listMissing = list.error instanceof ApiError && (list.error.status === 404 || list.error.status === 405);
  const refresh = () => { queryClient.invalidateQueries({ queryKey: ['passkeys'] }); refreshMe(); };
  const add = useMutation({
    mutationFn: async () => {
      const options = await post('/auth/passkeys/register/options');
      let response;
      try { response = await startRegistration({ optionsJSON: options }); } catch (e) { throw passkeyError(e); }
      return post('/auth/passkeys/register/verify', { name: name.trim() || t('Passkey'), response });
    },
    onSuccess: () => { toast(t('Passkey added')); setName(''); refresh(); },
  });
  const remove = useMutation({ mutationFn: (id: string | number) => del(`/auth/passkeys/${id}`), onSuccess: () => { toast(t('Passkey deleted')); refresh(); } });
  const rows = items(list.data as any) as PasskeyRow[];
  const lastFactor = !me.mfa.totp && me.mfa.passkeys <= 1;
  return (
    <section id="cles" className="card p-5" aria-labelledby="pk-title">
      <h2 id="pk-title" className="mb-1 flex items-center gap-2 font-semibold"><KeyRound className="h-4 w-4 text-stone-500" aria-hidden />{t('Passkeys')}</h2>
      <p className="mb-3 text-sm text-stone-600">{t('Fingerprint, face, device code or security key (FIDO2). They act as a second factor and allow sign-in without an e-mail code.')}</p>
      {!supported ? <p className="text-sm text-stone-500">{t('This browser does not support passkeys.')}</p> : (
        <form className="mb-3 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
          <div className="min-w-0 flex-1"><label className="label" htmlFor="pk-name">{t('Key name')}</label>
            <input id="pk-name" className="input" placeholder={t('e.g. office YubiKey')} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} /></div>
          <button className={forced ? 'btn-ghost' : 'btn-primary'} disabled={add.isPending}>{add.isPending ? t('Waiting for the device…') : t('Add a passkey')}</button>
        </form>
      )}
      <ErrorBox error={add.error ?? remove.error} />
      {!forced && (listMissing || list.isError ? (
        <p className="text-sm text-stone-600">{t('{count} passkey(s) registered.', { count: me.mfa.passkeys })}</p>
      ) : rows.length ? (
        <ul className="divide-y divide-stone-100 text-sm" aria-label={t('Registered passkeys')}>
          {rows.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 py-2">
              <div className="min-w-0"><div className="font-medium">{p.name}</div>
                <div className="text-xs text-stone-500">{t('Added on')}{' '}<When iso={p.created_at} date /> · {p.last_used_at ? <>{t('used on')}{' '}<When iso={p.last_used_at} /></> : t('never used')}</div></div>
              <button className="btn-danger btn-sm" disabled={remove.isPending || lastFactor} title={lastFactor ? t('Last second factor: add another one before deleting it') : undefined}
                aria-label={t('Delete the key "{name}"', { name: p.name })}
                onClick={() => { if (confirm(t('Delete the passkey "{name}"?', { name: p.name }))) remove.mutate(p.id); }}>{t('Delete')}</button>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-stone-500">{t('No passkeys.')}</p>)}
    </section>
  );
}

export function SecurityPage() {
  const me = useMe();
  return (
    <>
      <PageHeader title={t('Two-factor authentication')} subtitle={`${me.name} · ${me.email}`} />
      <div className="grid max-w-5xl gap-4 lg:grid-cols-2"><TotpCard /><PasskeysCard /></div>
    </>
  );
}

/** First sign-in: a second factor must be enrolled before the console opens. */
export function EnrolPage() {
  const me = useMe();
  const logout = useMutation({ mutationFn: () => post('/auth/logout'), onSettled: () => { setCsrf(null); queryClient.clear(); location.assign('/connexion'); } });
  return (
    <div className="min-h-screen bg-stone-50 px-4 py-8">
      <main className="mx-auto max-w-4xl">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-lg font-semibold">{t('Turn on two-factor authentication')}</h1>
          <button className="btn-ghost" onClick={() => logout.mutate()}><LogOut className="h-4 w-4" aria-hidden />{t('Sign out')}</button>
        </div>
        <div className="mb-4 flex gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" role="status">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <p>{t('Hello {name}. The console gives access to the accounts and billing of every customer: a second factor is', { name: me.name })} <b>{t('required')}</b> {t('for every team member. Set up the authenticator app or a passkey (ideally both) to continue.')}</p>
        </div>
        <div className="grid gap-4 md:grid-cols-2"><TotpCard forced /><PasskeysCard forced /></div>
      </main>
    </div>
  );
}
