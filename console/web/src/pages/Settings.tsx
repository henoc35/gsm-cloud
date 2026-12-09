import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { KeyRound, Save } from 'lucide-react';
import { get, put, queryClient, type Settings } from '../api';
import { useCan } from '../auth';
import { PROVIDER } from '../components/billing';
import { ErrorBox, Field, PageHeader, Q, SectionCard, useToast } from '../components/ui';
import { t } from '../i18n';

const PROVIDER_HELP: Record<string, string> = {
  polar: t('Cards, international (USD).'), paddle: t('Cards and PayPal, merchant of record (USD).'),
  paystack: t('Cards and mobile money, West Africa.'), cinetpay: 'Mobile money (Orange, MTN, Moov, Wave), XOF.',
};
const ENV: Record<string, string> = { polar: 'POLAR_*', paddle: 'PADDLE_*', paystack: 'PAYSTACK_*', cinetpay: 'CINETPAY_*' };

export function SettingsPage() {
  const q = useQuery({ queryKey: ['settings'], queryFn: () => get<Settings>('/settings') });
  return (
    <>
      <PageHeader title={t('Settings')} subtitle={t('Company, billing, payment providers and reminders')} />
      <Q q={q}>{(s) => <SettingsForm initial={s} />}</Q>
    </>
  );
}

function SettingsForm({ initial }: { initial: Settings }) {
  const can = useCan();
  const toast = useToast();
  const ro = !can('settings.edit');
  const [s, setS] = useState<Settings>(initial);
  const [retry, setRetry] = useState(initial.dunning.retry_days.join(', '));
  useEffect(() => { setS(initial); setRetry(initial.dunning.retry_days.join(', ')); }, [initial]);
  const retryDays = retry.split(/[,;\s]+/).filter(Boolean).map(Number);
  const retryOk = retryDays.every((n) => Number.isInteger(n) && n > 0) && retryDays.every((n, i) => i === 0 || n > retryDays[i - 1]);
  const m = useMutation({
    mutationFn: () => put<Settings>('/settings', { ...s, dunning: { ...s.dunning, retry_days: retryDays } }),
    onSuccess: (r) => { toast(t('Settings saved')); queryClient.setQueryData(['settings'], r ?? undefined); queryClient.invalidateQueries({ queryKey: ['settings'] }); },
  });
  const dirty = JSON.stringify({ ...s, dunning: { ...s.dunning, retry_days: retryDays } }) !== JSON.stringify(initial);
  const co = (k: keyof Settings['company']) => (e: { target: { value: string } }) => setS({ ...s, company: { ...s.company, [k]: e.target.value } });
  return (
    <form onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
      <fieldset disabled={ro} className="grid gap-4 lg:grid-cols-2">
        {ro && <p className="rounded-md bg-stone-100 p-2.5 text-sm text-stone-600 lg:col-span-2" role="status">{t('Read only: only the owner and administrators change these settings.')}</p>}
        <SectionCard title={t('Company (invoice details)')}>
          <div className="space-y-3">
            <Field label={t('Company name')} htmlFor="st-name"><input id="st-name" className="input" value={s.company.name} onChange={co('name')} required /></Field>
            <Field label={t('Address')} htmlFor="st-addr"><textarea id="st-addr" className="input" rows={3} value={s.company.address} onChange={co('address')} /></Field>
            <Field label={t('Tax id (NCC, VAT…)')} htmlFor="st-tax"><input id="st-tax" className="input" value={s.company.tax_id} onChange={co('tax_id')} /></Field>
          </div>
        </SectionCard>
        <SectionCard title={t('Billing')}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('Invoice prefix')} htmlFor="st-prefix" hint={t('Numbers: {value}-{value2}-00042', { value: s.invoice_prefix || 'GSMC', value2: new Date().getFullYear() })}><input id="st-prefix" className="input font-mono" value={s.invoice_prefix} onChange={(e) => setS({ ...s, invoice_prefix: e.target.value })} maxLength={16} /></Field>
            <Field label={t('Default currency')} htmlFor="st-cur"><select id="st-cur" className="input" value={s.default_currency} onChange={(e) => setS({ ...s, default_currency: e.target.value })}><option value="USD">USD ($ US)</option><option value="XOF">XOF (F CFA)</option></select></Field>
            <Field label={t('Trial length (days)')} htmlFor="st-trial"><input id="st-trial" type="number" min={0} max={90} className="input" value={s.trial_days} onChange={(e) => setS({ ...s, trial_days: Number(e.target.value) })} /></Field>
          </div>
        </SectionCard>
        <SectionCard title={t('Payment providers')}>
          <div className="mb-3 flex gap-2 rounded-md border border-sky-200 bg-sky-50 p-2.5 text-sm text-sky-900">
            <KeyRound className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <p>{t('The providers\' keys and secrets are read')}{' '}<b>{t('only from the environment variables')}</b>{' '}{t('on the server; the console neither shows nor stores them. Here you only turn each provider on or off.')}</p>
          </div>
          <ul className="divide-y divide-stone-100">
            {(Object.keys(s.providers) as (keyof Settings['providers'])[]).map((p) => (
              <li key={p} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0"><div className="text-sm font-medium">{PROVIDER[p] ?? p}
                  {s.providers[p].configured === false && <span className="ml-2 rounded bg-amber-50 px-1.5 text-[11px] font-normal text-amber-900 ring-1 ring-amber-200 ring-inset">{t('not configured')}</span>}
                  {s.providers[p].configured && <span className="ml-2 rounded bg-emerald-50 px-1.5 text-[11px] font-normal text-emerald-800 ring-1 ring-emerald-200 ring-inset">{t('configured')}</span>}</div>
                  <div className="text-xs text-stone-500">{PROVIDER_HELP[p]} {t('Secrets:')} <code>{ENV[p]}</code>{s.providers[p].configured === false && t(': missing, cannot be turned on.')}</div></div>
                <label className="relative inline-flex cursor-pointer items-center gap-2 text-sm">
                  <input type="checkbox" role="switch" className="peer sr-only" checked={s.providers[p].enabled} aria-checked={s.providers[p].enabled}
                    disabled={s.providers[p].configured === false && !s.providers[p].enabled}
                    onChange={(e) => setS({ ...s, providers: { ...s.providers, [p]: { ...s.providers[p], enabled: e.target.checked } } })} />
                  <span className="h-5 w-9 rounded-full bg-stone-300 transition peer-checked:bg-brand-600 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-500 after:absolute after:top-0.5 after:left-0.5 after:h-4 after:w-4 after:rounded-full after:bg-white after:transition peer-checked:after:translate-x-4" aria-hidden />
                  <span className="w-16">{s.providers[p].enabled ? t('On') : t('Off')}</span>
                  <span className="sr-only">{PROVIDER[p]}</span>
                </label>
              </li>
            ))}
          </ul>
        </SectionCard>
        <SectionCard title={t('Reminders (dunning)')}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('Retries (days after the failure)')} htmlFor="st-retry" hint={t('E.g. 1, 3, 7, ascending')}><input id="st-retry" className="input font-mono" value={retry} onChange={(e) => setRetry(e.target.value)} aria-invalid={!retryOk} /></Field>
            <Field label={t('Suspension after (days unpaid)')} htmlFor="st-susp" hint={t('The panel turns read-only; the sites keep running.')}><input id="st-susp" type="number" min={1} max={90} className="input" value={s.dunning.suspend_after_days} onChange={(e) => setS({ ...s, dunning: { ...s.dunning, suspend_after_days: Number(e.target.value) } })} /></Field>
          </div>
          {!retryOk && <p className="mt-2 text-sm text-red-700" role="alert">{t('Enter whole, increasing numbers of days.')}</p>}
        </SectionCard>
      </fieldset>
      {!ro && (
        <div className="sticky bottom-0 mt-4 flex items-center justify-end gap-3 border-t border-stone-200 bg-stone-50/95 py-3">
          <ErrorBox error={m.error} />
          {dirty && <span className="text-xs text-stone-500">{t('Unsaved changes')}</span>}
          <button className="btn-primary" disabled={!dirty || !retryOk || m.isPending}><Save className="h-4 w-4" aria-hidden />{m.isPending ? t('Saving…') : t('Save')}</button>
        </div>
      )}
    </form>
  );
}
