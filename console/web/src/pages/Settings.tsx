import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { KeyRound, Save } from 'lucide-react';
import { get, put, queryClient, type Settings } from '../api';
import { useCan } from '../auth';
import { PROVIDER } from '../components/billing';
import { ErrorBox, Field, PageHeader, Q, SectionCard, useToast } from '../components/ui';

const PROVIDER_HELP: Record<string, string> = {
  polar: 'Cartes, international (USD).', paddle: 'Cartes et PayPal, marchand de référence (USD).',
  paystack: 'Cartes et mobile money, Afrique de l’Ouest.', cinetpay: 'Mobile money (Orange, MTN, Moov, Wave), XOF.',
};
const ENV: Record<string, string> = { polar: 'POLAR_*', paddle: 'PADDLE_*', paystack: 'PAYSTACK_*', cinetpay: 'CINETPAY_*' };

export function SettingsPage() {
  const q = useQuery({ queryKey: ['settings'], queryFn: () => get<Settings>('/settings') });
  return (
    <>
      <PageHeader title="Paramètres" subtitle="Société, facturation, prestataires de paiement et relances" />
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
    onSuccess: (r) => { toast('Paramètres enregistrés'); queryClient.setQueryData(['settings'], r ?? undefined); queryClient.invalidateQueries({ queryKey: ['settings'] }); },
  });
  const dirty = JSON.stringify({ ...s, dunning: { ...s.dunning, retry_days: retryDays } }) !== JSON.stringify(initial);
  const co = (k: keyof Settings['company']) => (e: { target: { value: string } }) => setS({ ...s, company: { ...s.company, [k]: e.target.value } });
  return (
    <form onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
      <fieldset disabled={ro} className="grid gap-4 lg:grid-cols-2">
        {ro && <p className="rounded-md bg-stone-100 p-2.5 text-sm text-stone-600 lg:col-span-2" role="status">Lecture seule : seuls le propriétaire et les administrateurs modifient ces paramètres.</p>}
        <SectionCard title="Société (mentions des factures)">
          <div className="space-y-3">
            <Field label="Raison sociale" htmlFor="st-name"><input id="st-name" className="input" value={s.company.name} onChange={co('name')} required /></Field>
            <Field label="Adresse" htmlFor="st-addr"><textarea id="st-addr" className="input" rows={3} value={s.company.address} onChange={co('address')} /></Field>
            <Field label="Identifiant fiscal (NCC, TVA…)" htmlFor="st-tax"><input id="st-tax" className="input" value={s.company.tax_id} onChange={co('tax_id')} /></Field>
          </div>
        </SectionCard>
        <SectionCard title="Facturation">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Préfixe des factures" htmlFor="st-prefix" hint={`Numéros : ${s.invoice_prefix || 'GSMC'}-${new Date().getFullYear()}-00042`}><input id="st-prefix" className="input font-mono" value={s.invoice_prefix} onChange={(e) => setS({ ...s, invoice_prefix: e.target.value })} maxLength={16} /></Field>
            <Field label="Devise par défaut" htmlFor="st-cur"><select id="st-cur" className="input" value={s.default_currency} onChange={(e) => setS({ ...s, default_currency: e.target.value })}><option value="USD">USD ($ US)</option><option value="XOF">XOF (F CFA)</option></select></Field>
            <Field label="Durée de l'essai (jours)" htmlFor="st-trial"><input id="st-trial" type="number" min={0} max={90} className="input" value={s.trial_days} onChange={(e) => setS({ ...s, trial_days: Number(e.target.value) })} /></Field>
          </div>
        </SectionCard>
        <SectionCard title="Prestataires de paiement">
          <div className="mb-3 flex gap-2 rounded-md border border-sky-200 bg-sky-50 p-2.5 text-sm text-sky-900">
            <KeyRound className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <p>Les clés et secrets des prestataires sont lus <b>uniquement dans les variables d'environnement</b> du serveur ; la console ne les affiche ni ne les enregistre. Ici, vous activez ou désactivez seulement chaque prestataire.</p>
          </div>
          <ul className="divide-y divide-stone-100">
            {(Object.keys(s.providers) as (keyof Settings['providers'])[]).map((p) => (
              <li key={p} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0"><div className="text-sm font-medium">{PROVIDER[p] ?? p}
                  {s.providers[p].configured === false && <span className="ml-2 rounded bg-amber-50 px-1.5 text-[11px] font-normal text-amber-900 ring-1 ring-amber-200 ring-inset">non configuré</span>}
                  {s.providers[p].configured && <span className="ml-2 rounded bg-emerald-50 px-1.5 text-[11px] font-normal text-emerald-800 ring-1 ring-emerald-200 ring-inset">configuré</span>}</div>
                  <div className="text-xs text-stone-500">{PROVIDER_HELP[p]} Secrets : <code>{ENV[p]}</code>{s.providers[p].configured === false && ' — absents : activation impossible.'}</div></div>
                <label className="relative inline-flex cursor-pointer items-center gap-2 text-sm">
                  <input type="checkbox" role="switch" className="peer sr-only" checked={s.providers[p].enabled} aria-checked={s.providers[p].enabled}
                    disabled={s.providers[p].configured === false && !s.providers[p].enabled}
                    onChange={(e) => setS({ ...s, providers: { ...s.providers, [p]: { ...s.providers[p], enabled: e.target.checked } } })} />
                  <span className="h-5 w-9 rounded-full bg-stone-300 transition peer-checked:bg-brand-600 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-500 after:absolute after:top-0.5 after:left-0.5 after:h-4 after:w-4 after:rounded-full after:bg-white after:transition peer-checked:after:translate-x-4" aria-hidden />
                  <span className="w-16">{s.providers[p].enabled ? 'Activé' : 'Désactivé'}</span>
                  <span className="sr-only">{PROVIDER[p]}</span>
                </label>
              </li>
            ))}
          </ul>
        </SectionCard>
        <SectionCard title="Relances (dunning)">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nouvelles tentatives (jours après l'échec)" htmlFor="st-retry" hint="Ex. 1, 3, 7 — croissants"><input id="st-retry" className="input font-mono" value={retry} onChange={(e) => setRetry(e.target.value)} aria-invalid={!retryOk} /></Field>
            <Field label="Suspension après (jours d'impayé)" htmlFor="st-susp" hint="Le panneau passe en lecture seule ; les sites continuent de fonctionner."><input id="st-susp" type="number" min={1} max={90} className="input" value={s.dunning.suspend_after_days} onChange={(e) => setS({ ...s, dunning: { ...s.dunning, suspend_after_days: Number(e.target.value) } })} /></Field>
          </div>
          {!retryOk && <p className="mt-2 text-sm text-red-700" role="alert">Saisissez des nombres de jours entiers et croissants.</p>}
        </SectionCard>
      </fieldset>
      {!ro && (
        <div className="sticky bottom-0 mt-4 flex items-center justify-end gap-3 border-t border-stone-200 bg-stone-50/95 py-3">
          <ErrorBox error={m.error} />
          {dirty && <span className="text-xs text-stone-500">Modifications non enregistrées</span>}
          <button className="btn-primary" disabled={!dirty || !retryOk || m.isPending}><Save className="h-4 w-4" aria-hidden />{m.isPending ? 'Enregistrement…' : 'Enregistrer'}</button>
        </div>
      )}
    </form>
  );
}
