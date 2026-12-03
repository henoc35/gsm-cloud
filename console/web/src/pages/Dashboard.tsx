import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, CircleOff } from 'lucide-react';
import { get, type Dashboard } from '../api';
import { DailyColumns, Segmented } from '../components/charts';
import { PageHeader, Q } from '../components/ui';
import { money, moneyCompact, num, pct } from '../format';

function Tile({ label, value, sub, to, tone }: { label: string; value: ReactNode; sub?: ReactNode; to?: string; tone?: 'bad' | 'ok' }) {
  const body = (
    <>
      <div className="text-xs font-medium text-stone-500">{label}</div>
      <div className="mt-1 flex items-center gap-1.5 text-2xl font-semibold tracking-tight">
        {tone === 'bad' && <AlertTriangle className="h-5 w-5 text-red-600" aria-label="À traiter" />}
        {tone === 'ok' && <CheckCircle2 className="h-5 w-5 text-emerald-600" aria-label="Rien à signaler" />}
        {value}
      </div>
      {sub && <div className="mt-0.5 text-xs text-stone-500">{sub}</div>}
    </>
  );
  return to
    ? <Link to={to} className="card block p-3.5 hover:border-line-strong focus-visible:outline-2 focus-visible:outline-brand-500">{body}</Link>
    : <div className="card p-3.5">{body}</div>;
}

export function DashboardPage() {
  const q = useQuery({ queryKey: ['dashboard'], queryFn: () => get<Dashboard>('/dashboard'), refetchInterval: 60_000 });
  const [cur, setCur] = useState<string | null>(null);
  return (
    <>
      <PageHeader title="Tableau de bord" subtitle="Vue d'ensemble de Navirack Cloud — montants par devise, jamais additionnés entre devises" />
      <Q q={q}>{(d) => {
        const signups = d.signups_30d.map((p) => ({ date: p.date, value: p.count }));
        const totalSignups = signups.reduce((s, p) => s + p.value, 0);
        // Currencies: default first, then the others seen in MRR or revenue.
        const currencies = [...new Set([d.currency, ...(d.mrr ?? []).map((m) => m.currency), ...d.revenue_30d.map((r) => r.currency)])];
        const mrr = currencies.map((c) => ({ currency: c, cents: (d.mrr ?? []).find((m) => m.currency === c)?.cents ?? (c === d.currency ? d.mrr_cents : 0) }));
        const shown = cur && currencies.includes(cur) ? cur : d.currency;
        const revenue = d.revenue_30d.filter((r) => r.currency === shown).map((p) => ({ date: p.date, value: p.cents }));
        const totalRevenue = revenue.reduce((s, p) => s + p.value, 0);
        const bestDay = revenue.reduce((b, p) => (p.value > b.value ? p : b), { date: '', value: 0 });
        return (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div className="card p-3.5 sm:col-span-2">
                <div className="text-xs font-medium text-stone-500">Revenu mensuel récurrent (MRR)</div>
                <dl className="mt-1 flex flex-wrap gap-x-6 gap-y-1">
                  {mrr.map((m, i) => (
                    <div key={m.currency}>
                      <dt className="sr-only">MRR en {m.currency}</dt>
                      <dd className={`font-semibold tracking-tight ${i === 0 ? 'text-3xl xl:text-4xl' : 'text-2xl text-stone-700'}`}>{money(m.cents, m.currency)}</dd>
                    </div>
                  ))}
                </dl>
                <div className="mt-1 text-xs text-stone-500">Churn sur 30 jours : <b className="text-stone-800">{pct(d.churn_rate_30d)}</b></div>
              </div>
              <Tile label="Paiements échoués (7 j)" value={num(d.failed_payments_7d)} tone={d.failed_payments_7d > 0 ? 'bad' : 'ok'} to="/paiements?status=failed" sub="Relances automatiques en cours" />
              <Tile label="Alertes ouvertes" value={num(d.open_alerts)} tone={d.open_alerts > 0 ? 'bad' : 'ok'} to="/alertes" sub="Paiements, serveurs, licences" />
              <Tile label="Serveurs" to="/serveurs"
                value={<span>{num(d.servers.online)}<span className="text-base font-normal text-stone-500"> / {num(d.servers.total)} en ligne</span></span>}
                sub={d.servers.offline > 0
                  ? <span className="inline-flex items-center gap-1 font-medium text-red-700"><CircleOff className="h-3.5 w-3.5" aria-hidden />{num(d.servers.offline)} hors ligne</span>
                  : 'Tous joignables'} />
            </div>

            <section className="card p-4" aria-labelledby="cust-title">
              <div className="mb-3 flex items-baseline justify-between gap-2">
                <h2 id="cust-title" className="text-sm font-semibold">Clients par statut</h2>
                <Link to="/clients" className="text-xs text-brand-700 hover:underline">{num(d.customers.total)} clients actifs ou en essai{d.customers.closed ? ` · ${num(d.customers.closed)} fermés` : ''}</Link>
              </div>
              <Segmented label="Clients par statut" parts={[
                { key: 'active', label: 'Actifs', value: d.customers.active, color: 'var(--color-emerald-700)' },
                { key: 'trialing', label: 'En essai', value: d.customers.trialing, color: 'var(--color-sky-700)' },
                { key: 'past_due', label: 'Impayés', value: d.customers.past_due, color: 'var(--color-amber-700)' },
                { key: 'suspended', label: 'Suspendus', value: d.customers.suspended, color: 'var(--color-red-700)' },
              ]} />
            </section>

            <div className="grid gap-4 lg:grid-cols-2">
              <section className="card min-w-0 p-4">
                <DailyColumns title="Inscriptions — 30 derniers jours" points={signups} integer format={(v) => num(v)}
                  summary={`${num(totalSignups)} inscriptions, ${num(Math.round((totalSignups / Math.max(1, signups.length)) * 10) / 10)} par jour en moyenne`} />
              </section>
              <section className="card min-w-0 p-4">
                {currencies.length > 1 && (
                  <div role="radiogroup" aria-label="Devise des encaissements" className="mb-2 inline-flex rounded-md border border-stone-200 p-0.5 text-xs">
                    {currencies.map((c) => (
                      <button key={c} type="button" role="radio" aria-checked={c === shown} onClick={() => setCur(c)}
                        className={`rounded px-2 py-0.5 focus-visible:outline-2 focus-visible:outline-brand-500 ${c === shown ? 'bg-brand-600 font-semibold text-brand-ink' : 'text-stone-600 hover:bg-stone-100'}`}>{c}</button>
                    ))}
                  </div>
                )}
                <DailyColumns key={shown} title={`Encaissements nets — 30 derniers jours (${shown})`} points={revenue} format={(v) => money(v, shown)} formatAxis={(v) => moneyCompact(v, shown)}
                  summary={`${money(totalRevenue, shown)} encaissés${bestDay.date ? `, meilleur jour ${money(bestDay.value, shown)}` : ''}`} />
              </section>
            </div>
          </div>
        );
      }}</Q>
    </>
  );
}
