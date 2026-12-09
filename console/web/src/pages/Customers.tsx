import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ShieldCheck, ShieldOff } from 'lucide-react';
import { get, items, type Customer, type Plan } from '../api';
import { DataTable, ErrorBox, Filters, Loading, Money, PageHeader, Pagination, Status, When, type Column } from '../components/ui';
import { COUNTRY, num } from '../format';
import { useList } from '../list';
import { t } from '../i18n';

export const CURRENCIES: [string, string][] = [['USD', '$ US (USD)'], ['XOF', 'F CFA (XOF)'], ['EUR', '€ (EUR)']];
export const CUSTOMER_STATUSES: [string, string][] = [['trialing', t('Trial')], ['active', t('Active')], ['past_due', t('Unpaid')], ['suspended', t('Suspended')], ['closed', t('Closed')]];

export function usePlans() {
  return useQuery({ queryKey: ['plans'], queryFn: () => get<Plan[]>('/plans'), staleTime: 5 * 60_000, select: (d) => items<Plan>(d as any) });
}

/** Search box that only updates the URL after a short pause. */
export function SearchInput({ value, onChange, label, placeholder }: { value: string; onChange: (v: string) => void; label: string; placeholder?: string }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  useEffect(() => { if (v === value) return; const t = setTimeout(() => onChange(v), 300); return () => clearTimeout(t); }, [v]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="w-full sm:w-72">
      <label className="label" htmlFor="list-q">{label}</label>
      <input id="list-q" type="search" className="input" value={v} placeholder={placeholder} onChange={(e) => setV(e.target.value)} />
    </div>
  );
}

export function Select({ id, label, value, onChange, options, all = t('All') }: { id: string; label: string; value: string; onChange: (v: string) => void; options: [string, string][]; all?: string }) {
  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <select id={id} className="input w-auto pr-8" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{all}</option>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </div>
  );
}

export function CustomersPage() {
  // The API sorts by MRR only within one currency (422 currency_required otherwise): never mix $ US and F CFA.
  const [sp] = useSearchParams();
  const mrrSortable = !!sp.get('currency');
  const l = useList<Customer>('customers', '/customers', { filters: ['status', 'plan', 'country', 'currency', 'tag'], sort: 'created_at', blockedSorts: mrrSortable ? [] : ['mrr_cents'] });
  const plans = usePlans();
  const cols: Column<Customer>[] = [
    { key: 'who', header: t('Customer'), sort: 'email', cell: (c) => (
      <Link to={`/clients/${c.id}`} className="block min-w-0 max-w-[18rem]">
        <span className="block truncate font-medium text-brand-800 hover:underline">{c.company || c.name}</span>
        <span className="block truncate text-xs text-stone-500">{c.email}{c.company && c.name ? ` · ${c.name}` : ''}</span>
      </Link>
    ) },
    { key: 'status', header: t('Status'), sort: 'status', cell: (c) => <Status value={c.status} /> },
    { key: 'plan', header: t('Plan'), cell: (c) => c.plan?.name ?? <span className="text-stone-400">—</span>, hideBelow: 'md' },
    { key: 'mrr', header: mrrSortable ? 'MRR' : <span title={t('Choose a currency to sort by MRR')}>MRR</span>, sort: mrrSortable ? 'mrr_cents' : undefined, align: 'right', cell: (c) => <Money cents={c.mrr_cents} currency={c.currency} /> },
    { key: 'servers', header: t('Servers'), sort: 'servers_count', align: 'right', cell: (c) => <span className="tabular">{num(c.servers_count)}</span> },
    { key: 'country', header: t('Country'), cell: (c) => COUNTRY(c.country), hideBelow: 'lg' },
    { key: 'mfa', header: '2FA', hideBelow: 'xl', cell: (c) => c.mfa_enabled
      ? <span className="inline-flex items-center gap-1 text-xs text-emerald-800"><ShieldCheck className="h-3.5 w-3.5" aria-hidden />{t('yes')}</span>
      : <span className="inline-flex items-center gap-1 text-xs text-stone-500"><ShieldOff className="h-3.5 w-3.5" aria-hidden />{t('no')}</span> },
    { key: 'tags', header: t('Tags'), hideBelow: 'xl', cell: (c) => <span className="flex flex-wrap gap-1">{c.tags.slice(0, 3).map((t) => <span key={t} className="rounded bg-stone-100 px-1.5 text-xs text-stone-700">{t}</span>)}</span> },
    { key: 'created', header: t('Sign-up'), sort: 'created_at', cell: (c) => <When iso={c.created_at} date />, hideBelow: 'md' },
    { key: 'login', header: t('Last sign-in'), sort: 'last_login_at', cell: (c) => <When iso={c.last_login_at} />, hideBelow: 'lg' },
  ];
  const d = l.query.data;
  return (
    <>
      <PageHeader title={t('Customers')} subtitle={d ? t('{count} Navirack Cloud accounts', { count: num(d.total) }) : undefined} />
      <Filters>
        <SearchInput label={t('Search')} placeholder={t('E-mail, name or company')} value={l.params.q} onChange={(q) => l.set({ q })} />
        <Select id="f-status" label={t('Status')} value={l.params.status} onChange={(status) => l.set({ status })} options={CUSTOMER_STATUSES} />
        <Select id="f-plan" label={t('Plan')} value={l.params.plan} onChange={(plan) => l.set({ plan })} options={(plans.data ?? []).map((p) => [p.code, p.name])} />
        <Select id="f-currency" label={t('Currency')} value={l.params.currency} onChange={(currency) => l.set({ currency })} all={t('All currencies')} options={CURRENCIES} />
        <div>
          <label className="label" htmlFor="f-tag">{t('Tag')}</label>
          <input id="f-tag" className="input w-32" value={l.params.tag} onChange={(e) => l.set({ tag: e.target.value.trim() })} placeholder="vip" />
        </div>
        <div>
          <label className="label" htmlFor="f-country">{t('Country (code)')}</label>
          <input id="f-country" className="input w-24 uppercase" maxLength={2} value={l.params.country} onChange={(e) => l.set({ country: e.target.value.toUpperCase() })} placeholder="CI" />
        </div>
        {(l.params.q || l.params.status || l.params.plan || l.params.country || l.params.currency || l.params.tag) && <button type="button" className="btn-ghost" onClick={() => l.set({ q: '', status: '', plan: '', country: '', currency: '', tag: '' })}>{t('Clear the filters')}</button>}
      </Filters>
      {!mrrSortable && <p className="-mt-1 mb-2 text-xs text-stone-500">{t('Sort by MRR: choose a currency first (amounts in US$ and CFA francs cannot be compared).')}</p>}
      {l.query.isLoading ? <Loading /> : l.query.error ? <ErrorBox error={l.query.error} /> : d && (
        <div className={l.query.isFetching ? 'opacity-70 transition-opacity' : ''}>
          <DataTable caption={t('Customers')} rows={d.items} columns={cols} rowKey={(c) => c.id} href={(c) => `/clients/${c.id}`} sort={l.sort} order={l.order} onSort={l.onSort} empty={t('No customer matches these filters.')} />
          <Pagination page={d.page} perPage={d.per_page} total={d.total} onPage={(page) => l.set({ page })} />
        </div>
      )}
    </>
  );
}
