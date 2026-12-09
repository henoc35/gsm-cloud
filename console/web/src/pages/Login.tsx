import { useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { browserSupportsWebAuthn, startAuthentication } from '@simplewebauthn/browser';
import { KeyRound } from 'lucide-react';
import { ApiError, post, queryClient } from '../api';
import { ErrorBox } from '../components/ui';
import { t } from '../i18n';

/** WebAuthn errors (cancelled prompt, unknown key) in plain French. */
export function passkeyError(e: unknown): Error {
  if (e instanceof ApiError) return e;
  const name = (e as { name?: string })?.name;
  if (name === 'NotAllowedError' || name === 'AbortError') return new Error(t('Operation cancelled or timed out.'));
  if (name === 'InvalidStateError') return new Error(t('This passkey is already registered.'));
  return new Error(t('Passkey not available on this device or browser.'));
}

/** Six-digit code field: accepts a pasted code with spaces or dashes. */
export function CodeInput({ id, label, value, onChange, autoFocus, hint }: { id: string; label: string; value: string; onChange: (v: string) => void; autoFocus?: boolean; hint?: string }) {
  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <input id={id} className="input font-mono text-base tracking-[0.4em]" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6}
        title={t('6 digits')} aria-describedby={hint ? `${id}-hint` : undefined}
        value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))} autoFocus={autoFocus} required />
      {hint && <p id={`${id}-hint`} className="mt-1 text-xs text-stone-500">{hint}</p>}
    </div>
  );
}

type Step = 'email' | 'code' | 'totp' | 'passkey';

/** `resume`: a pre-session already passed the e-mail code (page reloaded during the second factor). */
export function LoginPage({ resume }: { resume?: { email: string; methods: string[] } }) {
  const [step, setStep] = useState<Step>(resume ? (resume.methods[0] === 'passkey' ? 'passkey' : 'totp') : 'email');
  const [email, setEmail] = useState(resume?.email ?? '');
  const [code, setCode] = useState('');
  const [totp, setTotp] = useState('');
  const [resendIn, setResendIn] = useState(0);
  const [methods, setMethods] = useState<string[]>(resume?.methods ?? []);
  const webauthn = typeof window !== 'undefined' && browserSupportsWebAuthn();
  useEffect(() => { if (resendIn <= 0) return; const t = setTimeout(() => setResendIn(resendIn - 1), 1000); return () => clearTimeout(t); }, [resendIn]);

  // The session cookie is set by the API; reloading /auth/me lets the app route to the console (or to 2FA enrolment).
  const done = () => queryClient.invalidateQueries({ queryKey: ['me'] });

  const start = useMutation({
    mutationFn: () => post('/auth/login/start', { email: email.trim() }),
    onSuccess: () => { setStep('code'); setCode(''); setResendIn(60); },
  });
  const verify = useMutation({
    // → { mfa, methods, enrol_required, csrf }: the API opens a pre-session (second factor, or enrolment if none yet).
    mutationFn: () => post<{ mfa: 'totp' | 'passkey' | null; methods?: string[]; enrol_required?: boolean }>('/auth/login/verify', { email: email.trim(), code }),
    onSuccess: (r) => {
      setMethods(r?.methods ?? (r?.mfa ? [r.mfa] : []));
      if (r?.mfa === 'totp') setStep('totp'); else if (r?.mfa === 'passkey') setStep('passkey'); else done();
    },
  });
  const second = useMutation({ mutationFn: () => post('/auth/login/totp', { code: totp }), onSuccess: done });
  const passkey = useMutation({
    mutationFn: async () => {
      const options = await post('/auth/passkey/options', step === 'passkey' ? {} : { email: email.trim() || undefined });
      let response;
      try { response = await startAuthentication({ optionsJSON: options }); } catch (e) { throw passkeyError(e); }
      return post('/auth/passkey/verify', { response });
    },
    onSuccess: done,
  });
  const reset = () => { if (resume) post('/auth/logout').catch(() => {}); setStep('email'); setCode(''); setTotp(''); [start, verify, second, passkey].forEach((m) => m.reset()); };
  const pending = start.isPending || verify.isPending || second.isPending || passkey.isPending;
  const error = start.error ?? verify.error ?? second.error ?? passkey.error;
  const submit = () => { if (step === 'email') start.mutate(); else if (step === 'code') verify.mutate(); else if (step === 'totp') second.mutate(); else passkey.mutate(); };

  const stepNo = step === 'email' ? 1 : step === 'code' ? 2 : 3;
  return (
    <div className="flex min-h-screen items-center justify-center bg-shell p-4">
      <main className="w-full max-w-sm">
        <form className="card space-y-4 border-transparent p-6 shadow-pop" onSubmit={(e) => { e.preventDefault(); submit(); }} aria-describedby="login-step">
          <div>
            <img src="/brand/navirack-proue-logo-clair.svg" alt="" className="mb-3 h-9 w-auto" />
            <h1 className="text-lg font-semibold">Navirack Cloud — Console</h1>
            <p className="text-sm text-stone-500">{t('Access restricted to the operations team')}</p>
          </div>
          <ol className="flex gap-1" aria-label={t('Sign-in steps')}>
            {[t('E-mail address'), t('Code received'), t('Second factor')].map((l, i) => (
              <li key={l} className="flex-1" aria-current={stepNo === i + 1 ? 'step' : undefined}>
                <div className={`h-1 rounded-full ${stepNo > i ? 'bg-brand-600' : 'bg-stone-200'}`} />
                <span className={`mt-1 block text-[11px] ${stepNo === i + 1 ? 'font-medium text-stone-800' : 'text-stone-500'}`}>{i + 1}. {l}</span>
              </li>
            ))}
          </ol>
          <p id="login-step" className="sr-only">{t('Step {n} of 3', { n: stepNo })}</p>

          <div>
            <label className="label" htmlFor="email">{t('Work e-mail address')}</label>
            <input id="email" className="input" type="email" autoComplete="username webauthn" value={email} autoFocus={step === 'email'}
              onChange={(e) => setEmail(e.target.value)} readOnly={step !== 'email'} required />
            {step !== 'email' && <button type="button" className="mt-1 text-xs text-stone-600 underline" onClick={reset}>{t('Change address')}</button>}
          </div>

          {step === 'code' && (
            <div className="space-y-2">
              <p className="rounded-md bg-stone-50 p-2.5 text-sm text-stone-600" role="status">{t('If an account matches this address, a 6-digit code has just been sent to it. It is valid for 10 minutes.')}</p>
              <CodeInput id="email-code" label={t('Code received by e-mail')} value={code} onChange={setCode} autoFocus />
              <button type="button" className="text-xs text-stone-600 underline disabled:no-underline disabled:opacity-60" disabled={resendIn > 0 || pending} onClick={() => start.mutate()}>
                {resendIn > 0 ? t('Resend the code ({resendIn} s)', { resendIn }) : t('Resend the code')}
              </button>
            </div>
          )}

          {step === 'totp' && (
            <div className="space-y-2">
              <CodeInput id="totp" label={t('Authenticator app code')} value={totp} onChange={setTotp} autoFocus hint={t('The 6-digit code shown by Aegis, Google Authenticator, 1Password…')} />
              {webauthn && methods.includes('passkey') && <button type="button" className="text-xs text-stone-600 underline" onClick={() => { second.reset(); setStep('passkey'); }}>{t('Use a passkey instead')}</button>}
            </div>
          )}

          {step === 'passkey' && (
            <div className="space-y-2 rounded-md border border-stone-200 p-3">
              <p className="text-sm">{t('Confirm with your passkey (fingerprint, face, device code or security key).')}</p>
              {!webauthn && <p className="text-sm text-amber-800">{t('This browser does not support passkeys.')}</p>}
              {methods.includes('totp') && <button type="button" className="text-xs text-stone-600 underline" onClick={() => { passkey.reset(); setStep('totp'); }}>{t('Use the authenticator app instead')}</button>}
            </div>
          )}

          <ErrorBox error={error} />

          <button className="btn-primary w-full py-2" disabled={pending || (step === 'code' && code.length !== 6) || (step === 'totp' && totp.length !== 6) || (step === 'passkey' && !webauthn)}>
            {step === 'email' ? (start.isPending ? t('Sending…') : t('Get a code by e-mail'))
              : step === 'code' ? (verify.isPending ? t('Checking…') : t('Continue'))
              : step === 'totp' ? (second.isPending ? t('Checking…') : t('Sign in'))
              : passkey.isPending ? t('Waiting for the device…') : <><KeyRound className="h-4 w-4" aria-hidden />{t('Use my passkey')}</>}
          </button>

          {step === 'email' && webauthn && (
            <div className="border-t border-stone-100 pt-3">
              <button type="button" className="btn-ghost w-full" disabled={pending} onClick={() => { start.reset(); passkey.mutate(); }}>
                <KeyRound className="h-4 w-4" aria-hidden />{passkey.isPending ? t('Waiting for the device…') : t('Sign in with a passkey')}
              </button>
            </div>
          )}
        </form>
        <p className="mt-3 text-center text-xs text-shell-muted">{t('All actions are recorded in the audit log.')}</p>
      </main>
    </div>
  );
}
