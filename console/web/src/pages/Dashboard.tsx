import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, CircleOff } from 'lucide-react';
import { get, type Dashboard } from '../api';
import { DailyColumns, Segmented } from '../components/charts';
import { PageHeader, Q } from '../components/ui';
import { money, moneyCompact, num, pct } from '../format';
import { t } from '../i18n';

function Tile({ label, value, sub, to, tone }: { label: string; value: ReactNode; sub?: ReactNode; to?: string; tone?: 'bad' | 'ok' }) {
  const body = (
    <>
      <div className="text-xs font-medium text-stone-500">{label}</div>
      <div className="mt-1 flex items-center gap-1.5 text-2xl font-semibold tracking-tight">
        {tone === 'bad' && <AlertTriangle className="h-5 w-5 text-red-600" aria-label={t('To handle')} />}
        {tone === 'ok' && <CheckCircle2 className="h-5 w-5 text-emerald-600" aria-label={t('Nothing to report')} />}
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
      <PageHeader title={t('Dashboard')} subtitle={t('Navirack Cloud overview: amounts per currency, never added across currencies')} />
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
                <div className="text-xs font-medium text-stone-500">{t('Monthly recurring revenue (MRR)')}</div>
                <dl className="mt-1 flex flex-wrap gap-x-6 gap-y-1">
                  {mrr.map((m, i) => (
                    <div key={m.currency}>
                      <dt className="sr-only">{t('MRR in')} {m.currency}</dt>
                      <dd className={`font-semibold tracking-tight ${i === 0 ? 'text-3xl xl:text-4xl' : 'text-2xl text-stone-700'}`}>{money(m.cents, m.currency)}</dd>
                    </div>
                  ))}
                </dl>
                <div className="mt-1 text-xs text-stone-500">{t('30-day churn:')}{' '}<b className="text-stone-800">{pct(d.churn_rate_30d)}</b></div>
              </div>
              <Tile label={t('Failed payments (7 d)')} value={num(d.failed_payments_7d)} tone={d.failed_payments_7d > 0 ? 'bad' : 'ok'} to="/paiements?status=failed" sub={t('Automatic reminders in progress')} />
              <Tile label={t('Open alerts')} value={num(d.open_alerts)} tone={d.open_alerts > 0 ? 'bad' : 'ok'} to="/alertes" sub={t('Payments, servers, licences')} />
              <Tile label={t('Servers')} to="/serveurs"
                value={<span>{num(d.servers.online)}<span className="text-base font-normal text-stone-500"> / {num(d.servers.total)} en ligne</span></span>}
                sub={d.servers.offline > 0
                  ? <span className="inline-flex items-center gap-1 font-medium text-red-700"><CircleOff className="h-3.5 w-3.5" aria-hidden />{num(d.servers.offline)} hors ligne</span>
                  : t('All reachable')} />
            </div>

            <section className="card p-4" aria-labelledby="cust-title">
              <div className="mb-3 flex items-baseline justify-between gap-2">
                <h2 id="cust-title" className="text-sm font-semibold">{t('Customers by status')}</h2>
                <Link to="/clients" className="text-xs text-brand-700 hover:underline">{num(d.customers.total)} clients actifs ou en essai{d.customers.closed ? t(' · {value} closed', { value: num(d.customers.closed) }) : ''}</Link>
              </div>
              <Segmented label={t('Customers by status')} parts={[
                { key: 'active', label: t('Active accounts'), value: d.customers.active, color: 'var(--color-emerald-700)' },
                { key: 'trialing', label: t('On trial'), value: d.customers.trialing, color: 'var(--color-sky-700)' },
                { key: 'past_due', label: t('Unpaid'), value: d.customers.past_due, color: 'var(--color-amber-700)' },
                { key: 'suspended', label: t('Suspended accounts'), value: d.customers.suspended, color: 'var(--color-red-700)' },
              ]} />
            </section>

            <div className="grid gap-4 lg:grid-cols-2">
              <section className="card min-w-0 p-4">
                <DailyColumns title={t('Sign-ups, last 30 days')} points={signups} integer format={(v) => num(v)}
                  summary={t('{value} sign-ups, {value2} per day on average', { value: num(totalSignups), value2: num(Math.round((totalSignups / Math.max(1, signups.length)) * 10) / 10) })} />
              </section>
              <section className="card min-w-0 p-4">
                {currencies.length > 1 && (
                  <div role="radiogroup" aria-label={t('Collection currency')} className="mb-2 inline-flex rounded-md border border-stone-200 p-0.5 text-xs">
                    {currencies.map((c) => (
                      <button key={c} type="button" role="radio" aria-checked={c === shown} onClick={() => setCur(c)}
                        className={`rounded px-2 py-0.5 focus-visible:outline-2 focus-visible:outline-brand-500 ${c === shown ? 'bg-brand-600 font-semibold text-brand-ink' : 'text-stone-600 hover:bg-stone-100'}`}>{c}</button>
                    ))}
                  </div>
                )}
                <DailyColumns key={shown} title={t('Net receipts, last 30 days ({currency})', { currency: shown })} points={revenue} format={(v) => money(v, shown)} formatAxis={(v) => moneyCompact(v, shown)}
                  summary={bestDay.date ? t('{total} collected, best day {best}', { total: money(totalRevenue, shown), best: money(bestDay.value, shown) }) : t('{total} collected', { total: money(totalRevenue, shown) })} />
              </section>
            </div>
          </div>
        );
      }}</Q>
    </>
  );
}
