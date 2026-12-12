import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowRight, CheckCircle2, Plus, RefreshCw, Server, Trash2 } from 'lucide-react';
import { queryClient } from '../api';
import { CopyButton, ErrorBox, Field, Loading, Meter, Modal, Status, useToast } from '../components/ui';
import { COUNTRY, fmtDate, money } from '../format';
import { CodeInput } from '../pages/Login';
import { t } from '../i18n';
import { papi, pget, ppost, type NewPanel, type PortalInvoice, type PortalMe, type PortalPanel, type PortalPlan, type PortalServer } from './api';

const COUNTRIES = ['CI', 'SN', 'CM', 'BJ', 'BF', 'TG', 'ML', 'NE', 'GN', 'GA', 'CG', 'CD', 'MA', 'TN', 'DZ', 'MG', 'FR', 'BE', 'CH', 'CA', 'US', 'GB', 'DE', 'NG', 'GH', 'KE'];
const refreshMe = () => queryClient.invalidateQueries({ queryKey: ['portal-me'] });
const usePlans = () => useQuery({ queryKey: ['portal-plans'], queryFn: () => pget<{ plans: PortalPlan[]; trial_days: number; site_url: string }>('/plans'), staleTime: 300_000 });

function priceLine(p: PortalPlan) {
  return t('{base} per month, {n} servers included, then {extra} per extra server', {
    base: money(p.base_cents, p.currency), n: p.included_servers, extra: money(p.extra_server_cents, p.currency),
  });
}

// ---------------------------------------------------------------- sign-up and sign-in
function AuthFrame({ title, subtitle, children, footer }: { title: string; subtitle: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-shell p-4">
      <main className="w-full max-w-md">
        <div className="card space-y-4 border-transparent p-6 shadow-pop">
          <div>
            <img src="/brand/navirack-proue-logo-clair.svg" alt="Navirack Cloud" className="mb-3 h-9 w-auto" />
            <h1 className="font-display text-xl font-semibold">{title}</h1>
            <div className="mt-0.5 text-sm text-stone-500">{subtitle}</div>
          </div>
          {children}
        </div>
        {footer && <div className="mt-3 text-center text-sm text-shell-muted">{footer}</div>}
      </main>
    </div>
  );
}

/** Second step shared by sign-up and sign-in: the 6-digit code sent by e-mail. */
function CodeStep({ email, onBack, resend }: { email: string; onBack: () => void; resend: () => Promise<unknown> }) {
  const [code, setCode] = useState('');
  const [wait, setWait] = useState(60);
  useEffect(() => { if (wait <= 0) return; const x = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(x); }, [wait]);
  const verify = useMutation({ mutationFn: () => ppost<PortalMe>('/login/verify', { email, code }), onSuccess: refreshMe });
  const again = useMutation({ mutationFn: resend, onSuccess: () => setWait(60) });
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); verify.mutate(); }}>
      <p className="rounded-md bg-stone-50 p-2.5 text-sm text-stone-600" role="status">
        {t('A 6-digit code has been sent to {email}. It is valid for 10 minutes.', { email })}
      </p>
      <CodeInput id="code" label={t('Code received by e-mail')} value={code} onChange={setCode} autoFocus />
      <ErrorBox error={verify.error ?? again.error} />
      <button className="btn-primary w-full py-2" disabled={verify.isPending || code.length !== 6}>{verify.isPending ? t('Checking…') : t('Open my account')}</button>
      <div className="flex justify-between text-xs text-stone-600">
        <button type="button" className="underline" onClick={onBack}>{t('Change address')}</button>
        <button type="button" className="underline disabled:no-underline disabled:opacity-60" disabled={wait > 0 || again.isPending} onClick={() => again.mutate()}>
          {wait > 0 ? t('Resend the code ({resendIn} s)', { resendIn: wait }) : t('Resend the code')}
        </button>
      </div>
    </form>
  );
}

export function SignupPage() {
  const plans = usePlans();
  const [f, setF] = useState({ name: '', email: '', company: '', country: 'CI', accept_terms: false });
  const [sent, setSent] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const signup = useMutation({ mutationFn: () => ppost('/signup', { ...f, email: f.email.trim(), company: f.company.trim() || null }), onSuccess: () => setSent(true) });
  const plan = plans.data?.plans[0];
  const site = plans.data?.site_url ?? '';
  const submit = (e: FormEvent) => { e.preventDefault(); signup.mutate(); };
  return (
    <AuthFrame
      title={t('Create your Navirack Cloud account')}
      subtitle={plans.data && plans.data.trial_days > 0
        ? <>{t('{days} days free, no card required.', { days: plans.data.trial_days })}{plan && <> {priceLine(plan)}.</>}</>
        : plan ? priceLine(plan) : null}
      footer={<>{t('Already have an account?')} <Link className="font-medium text-shell-ink underline" to="/login">{t('Sign in')}</Link></>}>
      {sent ? <CodeStep email={f.email.trim()} onBack={() => { setSent(false); signup.reset(); }} resend={() => ppost('/login/start', { email: f.email.trim() })} /> : (
        <form className="space-y-3" onSubmit={submit}>
          <Field label={t('Full name')} htmlFor="name"><input id="name" className="input" autoComplete="name" value={f.name} onChange={set('name')} required minLength={2} maxLength={120} autoFocus /></Field>
          <Field label={t('E-mail address')} htmlFor="email"><input id="email" className="input" type="email" autoComplete="email" value={f.email} onChange={set('email')} required maxLength={254} /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('Company (optional)')} htmlFor="company"><input id="company" className="input" autoComplete="organization" value={f.company} onChange={set('company')} maxLength={160} /></Field>
            <Field label={t('Country')} htmlFor="country">
              <select id="country" className="input" value={f.country} onChange={set('country')}>
                {COUNTRIES.map((c) => <option key={c} value={c}>{COUNTRY(c)}</option>)}
              </select>
            </Field>
          </div>
          <label className="flex items-start gap-2 text-sm text-stone-700">
            <input type="checkbox" className="mt-0.5" checked={f.accept_terms} onChange={(e) => setF({ ...f, accept_terms: e.target.checked })} required />
            <span>
              {t('I accept the terms of service and the')} <a className="underline" href={`${site}/confidentialite/`} target="_blank" rel="noreferrer">{t('privacy policy')}</a>.
              {' '}<a className="underline" href={`${site}/mentions-legales/`} target="_blank" rel="noreferrer">{t('Legal notice')}</a>
            </span>
          </label>
          <ErrorBox error={signup.error} />
          <button className="btn-primary w-full py-2" disabled={signup.isPending || !f.accept_terms}>{signup.isPending ? t('Sending…') : <>{t('Create my account')}<ArrowRight className="h-4 w-4" aria-hidden /></>}</button>
        </form>
      )}
    </AuthFrame>
  );
}

export function LoginPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const start = useMutation({ mutationFn: () => ppost('/login/start', { email: email.trim() }), onSuccess: () => setSent(true) });
  return (
    <AuthFrame title={t('Sign in to Navirack Cloud')} subtitle={t('No password: we send you a code by e-mail.')}
      footer={<>{t('New to Navirack Cloud?')} <Link className="font-medium text-shell-ink underline" to="/signup">{t('Create an account')}</Link></>}>
      {sent ? <CodeStep email={email.trim()} onBack={() => { setSent(false); start.reset(); }} resend={() => ppost('/login/start', { email: email.trim() })} /> : (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); start.mutate(); }}>
          <Field label={t('E-mail address')} htmlFor="email"><input id="email" className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus /></Field>
          <ErrorBox error={start.error} />
          <button className="btn-primary w-full py-2" disabled={start.isPending}>{start.isPending ? t('Sending…') : t('Get a code by e-mail')}</button>
        </form>
      )}
    </AuthFrame>
  );
}

// ---------------------------------------------------------------- customer area
function Card({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="card p-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="font-display text-base font-semibold">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

export function HomePage({ me }: { me: PortalMe }) {
  const s = me.subscription;
  const trialDays = s?.status === 'trialing' ? Math.max(0, Math.ceil((new Date(s.current_period_end).getTime() - Date.now()) / 86_400_000)) : 0;
  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-semibold">{t('Hello {name}', { name: me.customer.name.split(' ')[0] })}</h1>
        <p className="text-sm text-stone-500">{me.customer.company ?? me.customer.email}</p>
      </div>
      {s?.status === 'trialing' && (
        <div className="rounded-lg border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900">
          {t('Free trial: {days} days left (until {date}). Your first invoice will be issued at the end of the trial.', { days: trialDays, date: fmtDate(s.current_period_end) })}
        </div>
      )}
      {me.servers_count === 0 && (
        <div className="card flex flex-col gap-3 border-brand-300 p-5 sm:flex-row sm:items-center">
          <Server className="h-8 w-8 shrink-0 text-brand-700" aria-hidden />
          <div className="flex-1">
            <h2 className="font-semibold">{t('Connect your first server')}</h2>
            <p className="text-sm text-stone-600">{t('One command on your server installs Navirack and links it to your account. Then manage your sites, domains and backups from here.')}</p>
          </div>
          <Link to="/app/serveurs" className="btn-primary">{t('Connect a server')}<ArrowRight className="h-4 w-4" aria-hidden /></Link>
        </div>
      )}
      <div className="grid gap-4 md:grid-cols-3">
        <Card title={t('Subscription')}>
          {s ? (
            <div className="space-y-1 text-sm">
              <div className="flex items-center gap-2"><span className="font-medium">{s.plan.name}</span><Status value={s.status} /></div>
              <div className="text-stone-600">{priceLine(s.plan)}</div>
              <div className="text-stone-600">{s.status === 'trialing' ? t('Trial ends on {date}', { date: fmtDate(s.current_period_end) }) : t('Next renewal on {date}', { date: fmtDate(s.current_period_end) })}</div>
            </div>
          ) : <p className="text-sm text-stone-500">{t('No subscription.')}</p>}
        </Card>
        <Card title={t('Servers')}>
          <div className="font-display text-3xl font-semibold">{me.servers_count}</div>
          <p className="text-sm text-stone-600">{t('connected')}</p>
          {s && <p className="mt-2 text-sm text-stone-600">{t('Next period: {amount}', { amount: money(s.next_amount_cents, s.currency) })}</p>}
        </Card>
        <Card title={t('Invoices')}>
          {me.open_invoices.count > 0 ? (
            <div className="text-sm">
              <div className="font-display text-2xl font-semibold">{money(me.open_invoices.cents, me.open_invoices.currency ?? 'USD')}</div>
              <p className="text-stone-600">{t('{n} invoice(s) to pay', { n: me.open_invoices.count })}</p>
              <Link to="/app/factures" className="mt-2 inline-block text-brand-700 underline">{t('Pay now')}</Link>
            </div>
          ) : <p className="flex items-center gap-1.5 text-sm text-stone-600"><CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden />{t('Nothing to pay.')}</p>}
        </Card>
      </div>
    </div>
  );
}

function InstallInstructions({ data }: { data: { token: string; install_command: string } }) {
  return (
    <div className="space-y-3 text-sm">
      <p>{t('On your server (Ubuntu 22.04 or later, or Debian 12, as root), run this command. It installs Navirack and links it to your account:')}</p>
      <pre className="overflow-x-auto rounded-md bg-shell p-3 font-mono text-xs text-shell-ink whitespace-pre-wrap break-all">{data.install_command}</pre>
      <div className="flex gap-2"><CopyButton text={data.install_command} label={t('Copy the command')} /></div>
      <p className="rounded-md border border-amber-200 bg-amber-50 p-2.5 text-amber-900">
        {t('The command contains a secret key that is shown only once. Do not share it; if it leaks, generate a new one.')}
      </p>
      <p className="text-stone-600">{t('The installation appears as "In service" as soon as it contacts Navirack Cloud (usually less than 5 minutes after the command ends).')}</p>
    </div>
  );
}

export function ServersPage({ me }: { me: PortalMe }) {
  const toast = useToast();
  const q = useQuery({ queryKey: ['portal-servers'], queryFn: () => pget<{ panels: PortalPanel[]; servers: PortalServer[] }>('/servers'), refetchInterval: 30_000 });
  const [adding, setAdding] = useState(false);
  const [label, setLabel] = useState('');
  const [url, setUrl] = useState('');
  const [created, setCreated] = useState<{ token: string; install_command: string } | null>(null);
  const add = useMutation({
    mutationFn: () => ppost<NewPanel>('/panels', { label: label.trim(), url: url.trim() }),
    onSuccess: (r) => { setCreated(r); queryClient.invalidateQueries({ queryKey: ['portal-servers'] }); },
  });
  const rotate = useMutation({
    mutationFn: (id: number) => ppost<{ token: string; install_command: string }>(`/panels/${id}/token`),
    onSuccess: (r) => { setCreated(r); setAdding(true); },
  });
  const remove = useMutation({
    mutationFn: (id: number) => papi('DELETE', `/panels/${id}`),
    onSuccess: () => { toast(t('Installation removed')); queryClient.invalidateQueries({ queryKey: ['portal-servers'] }); },
    onError: (e) => toast((e as Error).message, 'error'),
  });
  const close = () => { setAdding(false); setCreated(null); setLabel(''); setUrl(''); add.reset(); refreshMe(); };
  const suspended = me.customer.status === 'suspended';
  const plan = me.subscription?.plan;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold">{t('Servers')}</h1>
          {plan && <p className="text-sm text-stone-500">{priceLine(plan)}.</p>}
        </div>
        <button type="button" className="btn-primary" disabled={suspended} onClick={() => setAdding(true)}><Plus className="h-4 w-4" aria-hidden />{t('Connect a server')}</button>
      </div>

      {q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : (
        <>
          <Card title={t('Installations')}>
            {q.data!.panels.length === 0 ? <p className="text-sm text-stone-500">{t('No installation yet. Click "Connect a server" to get the install command.')}</p> : (
              <ul className="divide-y divide-stone-100">
                {q.data!.panels.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
                    <div className="min-w-0 flex-1">
                      <div className="font-medium">{p.label ?? t('Installation {id}', { id: p.id })}</div>
                      <div className="text-xs text-stone-500">
                        {p.url ? <a className="underline" href={p.url} target="_blank" rel="noreferrer">{p.url}</a> : t('Waiting for the first connection')}
                        {p.version && <> · v{p.version}</>} · {t('{n} server(s)', { n: p.servers_count })}
                      </div>
                    </div>
                    <Status value={p.last_seen_at ? p.status : 'provisioning'} label={p.last_seen_at ? undefined : t('Waiting')} />
                    <button type="button" className="btn-ghost btn-sm" disabled={suspended || rotate.isPending} onClick={() => rotate.mutate(p.id)} title={t('New key: the old one stops working')}>
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden />{t('New key')}
                    </button>
                    {!p.last_seen_at && (
                      <button type="button" className="btn-ghost btn-sm" disabled={remove.isPending} onClick={() => remove.mutate(p.id)} aria-label={t('Remove')}>
                        <Trash2 className="h-3.5 w-3.5" aria-hidden />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
          {q.data!.servers.length > 0 && (
            <Card title={t('Connected servers')}>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-xs text-stone-500"><th className="py-1.5 font-medium">{t('Name')}</th><th className="font-medium">IP</th><th className="font-medium">{t('Status')}</th><th className="font-medium">{t('Sites')}</th><th className="w-40 font-medium">CPU</th><th className="w-40 font-medium">{t('Disk')}</th></tr></thead>
                  <tbody className="divide-y divide-stone-100">
                    {q.data!.servers.map((s) => (
                      <tr key={s.id}>
                        <td className="py-2 font-medium">{s.name}</td><td className="font-mono text-xs">{s.ip ?? '—'}</td><td><Status value={s.status} /></td><td>{s.sites_count}</td>
                        <td className="pr-3"><Meter value={s.cpu_pct} label="CPU" /></td><td className="pr-3"><Meter value={s.disk_pct} label={t('Disk')} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </>
      )}

      <Modal open={adding} onClose={close} title={created ? t('Install Navirack on your server') : t('Connect a server')} wide
        footer={created ? <button type="button" className="btn-primary" onClick={close}>{t('Done')}</button> : undefined}>
        {created ? <InstallInstructions data={created} /> : (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
            <Field label={t('Name of this installation')} htmlFor="label" hint={t('For you only, e.g. "Production" or "VPS Abidjan".')}>
              <input id="label" className="input" value={label} onChange={(e) => setLabel(e.target.value)} required maxLength={80} autoFocus />
            </Field>
            <Field label={t('Panel address (optional)')} htmlFor="url" hint={t('The domain you will use to open the panel, e.g. https://panel.example.com. It is filled in automatically after the installation.')}>
              <input id="url" className="input" type="url" placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} maxLength={300} />
            </Field>
            <ErrorBox error={add.error} />
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-ghost" onClick={close}>{t('Cancel')}</button>
              <button className="btn-primary" disabled={add.isPending}>{add.isPending ? t('Creating…') : t('Get the install command')}</button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

export function InvoicesPage() {
  const toast = useToast();
  const loc = useLocation();
  const paid = new URLSearchParams(loc.search).get('paid');
  const q = useQuery({ queryKey: ['portal-invoices'], queryFn: () => pget<PortalInvoice[]>('/invoices') });
  const [paying, setPaying] = useState<PortalInvoice | null>(null);
  const providers = useQuery({ queryKey: ['portal-providers', paying?.id], queryFn: () => pget<{ providers: string[] }>(`/invoices/${paying!.id}/providers`), enabled: !!paying });
  const pay = useMutation({
    mutationFn: (provider: string) => ppost<{ url: string }>(`/invoices/${paying!.id}/pay`, { provider }),
    onSuccess: (r) => location.assign(r.url),
    onError: (e) => toast((e as Error).message, 'error'),
  });
  const NAMES: Record<string, string> = { polar: t('Card (Polar)'), paddle: t('Card (Paddle)'), paystack: t('Card or mobile money (Paystack)'), cinetpay: t('Mobile money (CinetPay)'), fake: t('Test payment') };
  return (
    <div className="space-y-5">
      <h1 className="font-display text-2xl font-semibold">{t('Invoices')}</h1>
      {paid && <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900" role="status">{t('Thank you: the payment of invoice {number} is being confirmed.', { number: paid })}</div>}
      {q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : q.data!.length === 0 ? (
        <div className="card p-5 text-sm text-stone-500">{t('No invoice yet. The first one is issued at the end of the free trial.')}</div>
      ) : (
        <div className="card overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-stone-200 text-left text-xs text-stone-500"><th className="px-4 py-2 font-medium">{t('Number')}</th><th className="font-medium">{t('Date')}</th><th className="font-medium">{t('Period')}</th><th className="font-medium">{t('Amount')}</th><th className="font-medium">{t('Status')}</th><th /></tr></thead>
            <tbody className="divide-y divide-stone-100">
              {q.data!.map((i) => (
                <tr key={i.id}>
                  <td className="px-4 py-2 font-mono text-xs">{i.number}</td>
                  <td>{fmtDate(i.issued_at)}</td>
                  <td className="text-stone-600">{i.period_start ? `${fmtDate(i.period_start)} → ${fmtDate(i.period_end)}` : '—'}</td>
                  <td className="font-medium">{money(i.total_cents, i.currency)}</td>
                  <td><Status value={i.status} /></td>
                  <td className="space-x-2 px-4 text-right whitespace-nowrap">
                    <a className="btn-ghost btn-sm" href={i.pdf_url} target="_blank" rel="noreferrer">PDF</a>
                    {i.status === 'open' && <button type="button" className="btn-primary btn-sm" onClick={() => setPaying(i)}>{t('Pay')}</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Modal open={!!paying} onClose={() => setPaying(null)} title={paying ? t('Pay invoice {number}', { number: paying.number }) : ''}>
        {paying && (
          <div className="space-y-3 text-sm">
            <p>{t('Amount: {amount}', { amount: money(paying.total_cents, paying.currency) })}</p>
            {providers.isLoading ? <Loading /> : providers.data?.providers.length ? (
              <div className="grid gap-2">
                {providers.data.providers.map((p) => (
                  <button key={p} type="button" className="btn-ghost justify-start" disabled={pay.isPending} onClick={() => pay.mutate(p)}>{NAMES[p] ?? p}</button>
                ))}
              </div>
            ) : <p className="text-stone-600">{t('Online payment is not available yet for this currency. Contact us to pay by bank transfer or mobile money.')}</p>}
          </div>
        )}
      </Modal>
    </div>
  );
}

export function AccountPage({ me }: { me: PortalMe }) {
  const toast = useToast();
  const c = me.customer;
  const [f, setF] = useState({ name: c.name, company: c.company ?? '', country: c.country ?? '', phone: c.phone ?? '' });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = useMutation({
    mutationFn: () => papi('PATCH', '/profile', { name: f.name, company: f.company, phone: f.phone, country: f.country || null }),
    onSuccess: () => { toast(t('Saved')); refreshMe(); },
  });
  return (
    <div className="max-w-xl space-y-5">
      <h1 className="font-display text-2xl font-semibold">{t('Account')}</h1>
      <form className="card space-y-3 p-5" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <Field label={t('E-mail address')} htmlFor="email" hint={t('To change it, contact us.')}><input id="email" className="input" value={c.email} readOnly /></Field>
        <Field label={t('Full name')} htmlFor="name"><input id="name" className="input" value={f.name} onChange={set('name')} required minLength={2} maxLength={120} /></Field>
        <Field label={t('Company (optional)')} htmlFor="company"><input id="company" className="input" value={f.company} onChange={set('company')} maxLength={160} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('Country')} htmlFor="country">
            <select id="country" className="input" value={f.country} onChange={set('country')}>
              <option value="">—</option>
              {[...new Set([...(c.country ? [c.country] : []), ...COUNTRIES])].map((x) => <option key={x} value={x}>{COUNTRY(x)}</option>)}
            </select>
          </Field>
          <Field label={t('Phone (optional)')} htmlFor="phone"><input id="phone" className="input" type="tel" autoComplete="tel" value={f.phone} onChange={set('phone')} maxLength={40} /></Field>
        </div>
        <ErrorBox error={save.error} />
        <div className="flex justify-end"><button className="btn-primary" disabled={save.isPending}>{save.isPending ? t('Saving…') : t('Save')}</button></div>
      </form>
      <p className="text-xs text-stone-500">{t('Customer since {date}.', { date: fmtDate(c.created_at) })}</p>
    </div>
  );
}
