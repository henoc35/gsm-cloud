import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  Bell, BadgeCheck, ChevronDown, CreditCard, FileText, HardDrive, LayoutDashboard, LogOut, Menu, PanelsTopLeft, Repeat, ScrollText,
  Monitor, Moon, Search, Settings, ShieldCheck, Sun, UserCog, Users, X,
} from 'lucide-react';
import { setMode, useMode, type Mode } from '../theme';
import { get, items, post, qs, queryClient, setCsrf, type Alert, type Customer, type Page } from '../api';
import { can, ROLE_LABEL, useMe, type Action } from '../auth';
import { Status } from './ui';
import { t } from '../i18n';

const ICON = 'h-4 w-4 shrink-0';
type Item = { to: string; label: string; icon: typeof Users; end?: boolean; owner?: boolean; badge?: number; need?: Action };

export function Shell({ children }: { children: ReactNode }) {
  const me = useMe();
  const loc = useLocation();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [loc.pathname]);
  const alerts = useQuery({ queryKey: ['alerts'], queryFn: () => get<Alert[]>('/alerts'), staleTime: 60_000, refetchInterval: 120_000, enabled: can(me.role, 'alert.read') });
  const openAlerts = items(alerts.data).filter((a) => !a.resolved_at).length;

  const groups: [string | null, Item[]][] = [
    [null, [{ to: '/', label: t('Dashboard'), icon: LayoutDashboard, end: true }]],
    [t('Customers and billing'), [
      { to: '/clients', label: t('Customers'), icon: Users },
      { to: '/abonnements', label: t('Subscriptions'), icon: Repeat },
      { to: '/factures', label: t('Invoices'), icon: FileText },
      { to: '/paiements', label: t('Payments'), icon: CreditCard },
    ]],
    ['Infrastructure', [
      { to: '/serveurs', label: t('Servers'), icon: HardDrive },
      { to: '/panneaux', label: t('Panels'), icon: PanelsTopLeft },
      { to: '/licences', label: t('Hosting provider licences'), icon: BadgeCheck },
    ]],
    [t('Monitoring'), [
      { to: '/alertes', label: t('Alerts'), icon: Bell, badge: openAlerts, need: 'alert.read' },
      { to: '/audit', label: t('Audit log'), icon: ScrollText, need: 'audit.read' },
    ]],
    ['Console', [
      { to: '/equipe', label: t('Team'), icon: UserCog, owner: true },
      { to: '/parametres', label: t('Settings'), icon: Settings, need: 'settings.read' },
    ]],
  ];
  const link = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 ${isActive ? 'bg-brand-600 font-semibold text-brand-ink' : 'text-shell-muted hover:bg-surface/8 hover:text-shell-ink'}`;

  const sidebar = (
    <div className="flex h-full flex-col overflow-y-auto bg-shell px-2.5 py-3 text-shell-ink">
      <div className="mb-5 px-2 pt-1">
        <img src="/brand/navirack-proue-logo-sombre.svg" alt="Navirack Cloud" className="h-7 w-auto" />
        <div className="mt-1.5 truncate text-xs text-shell-muted">{t('Operations console')}</div>
      </div>
      <nav aria-label={t('Main navigation')} className="space-y-3">
        {groups.map(([title, list]) => {
          const visible = list.filter((i) => (!i.owner || me.role === 'owner') && (!i.need || can(me.role, i.need)));
          if (!visible.length) return null;
          return (
            <div key={title ?? 'main'}>
              {title && <div className="mb-1 px-2.5 text-[13px] font-semibold text-shell-muted/80">{title}</div>}
              <ul className="space-y-0.5">
                {visible.map((i) => (
                  <li key={i.to}>
                    <NavLink to={i.to} end={i.end} className={link}>
                      <i.icon className={ICON} aria-hidden /><span className="flex-1">{i.label}</span>
                      {!!i.badge && <span className="tabular rounded-sm bg-red-100 px-1.5 text-[11px] font-semibold text-red-800" aria-label={t('{count} open', { count: i.badge })}>{i.badge}</span>}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </nav>
      <p className="mt-auto px-2.5 pt-4 text-xs text-shell-muted/80">{t('Times shown: Abidjan (UTC+0). Hover a date for the UTC time.')}</p>
    </div>
  );

  return (
    <div className="min-h-screen lg:flex">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[70] focus:rounded focus:bg-surface focus:text-stone-900 focus:px-3 focus:py-2 focus:shadow">{t('Skip to content')}</a>
      <aside className="sticky top-0 hidden h-screen w-56 shrink-0 lg:block">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 bg-scrim" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-64 max-w-[85vw] shadow-pop">
            <button className="absolute top-3 right-2 z-10 rounded-md p-1 text-shell-muted hover:bg-surface/10" aria-label={t('Close the menu')} onClick={() => setOpen(false)} autoFocus><X className="h-5 w-5" /></button>
            {sidebar}
          </div>
        </div>
      )}
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-30 flex items-center gap-2 border-b border-stone-200 bg-surface/95 px-3 py-2 backdrop-blur lg:px-6">
          <button className="rounded-md p-1.5 hover:bg-stone-100 lg:hidden" aria-label={t('Open the menu')} aria-expanded={open} onClick={() => setOpen(true)}><Menu className="h-5 w-5" /></button>
          <GlobalSearch />
          <StaffMenu />
        </header>
        <main id="main" className="mx-auto max-w-[90rem] px-3 py-4 lg:px-6 lg:py-5">{children}</main>
      </div>
    </div>
  );
}

/** Customer search (e-mail, name, company) as an ARIA combobox. Ctrl/⌘ K or "/" focuses it. */
function GlobalSearch() {
  const nav = useNavigate();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  useEffect(() => { const t = setTimeout(() => setDebounced(q.trim()), 200); return () => clearTimeout(t); }, [q]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName);
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !typing)) { e.preventDefault(); input.current?.focus(); }
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, []);
  const res = useQuery({
    queryKey: ['search', debounced], enabled: debounced.length >= 2,
    queryFn: () => get<Page<Customer>>(`/customers${qs({ q: debounced, per_page: 8 })}`),
  });
  const list = debounced.length >= 2 ? items(res.data) : [];
  const go = (c: Customer) => { setOpen(false); setQ(''); input.current?.blur(); nav(`/clients/${c.id}`); };
  const show = open && debounced.length >= 2;
  return (
    <div className="relative max-w-md flex-1">
      <label htmlFor={`${id}-q`} className="sr-only">{t('Search for a customer')}</label>
      <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-stone-400" aria-hidden />
      <input ref={input} id={`${id}-q`} className="input pl-8" placeholder={t('Customer: e-mail, name, company…  (Ctrl K)')} autoComplete="off"
        role="combobox" aria-expanded={show} aria-controls={`${id}-list`} aria-autocomplete="list"
        aria-activedescendant={show && list[active] ? `${id}-o${active}` : undefined}
        value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); setActive(0); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(list.length - 1, a + 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
          else if (e.key === 'Enter') { e.preventDefault(); if (list[active]) go(list[active]); else if (q.trim()) { setOpen(false); nav(`/clients?q=${encodeURIComponent(q.trim())}`); } }
          else if (e.key === 'Escape') { setOpen(false); }
        }} />
      {show && (
        <ul id={`${id}-list`} role="listbox" aria-label={t('Customers found')} className="absolute top-full right-0 left-0 z-40 mt-1 max-h-80 overflow-y-auto rounded-md border border-stone-200 bg-surface py-1 shadow-pop">
          {res.isLoading && <li className="px-3 py-2 text-sm text-stone-500">{t('Search…')}</li>}
          {!res.isLoading && !list.length && <li className="px-3 py-2 text-sm text-stone-500">{t('No customer matches.')}</li>}
          {list.map((c, i) => (
            <li key={c.id} id={`${id}-o${i}`} role="option" aria-selected={i === active} onMouseDown={(e) => { e.preventDefault(); go(c); }} onMouseEnter={() => setActive(i)}
              className={`flex cursor-pointer items-center justify-between gap-2 px-3 py-1.5 text-sm ${i === active ? 'bg-brand-50' : ''}`}>
              <span className="min-w-0"><span className="block truncate font-medium">{c.company || c.name}</span><span className="block truncate text-xs text-stone-500">{c.email}{c.company && c.name ? ` · ${c.name}` : ''}</span></span>
              <Status value={c.status} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function StaffMenu() {
  const me = useMe();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close); return () => document.removeEventListener('mousedown', close);
  }, [open]);
  useEffect(() => { if (open) box.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus(); }, [open]);
  const logout = useMutation({
    mutationFn: () => post('/auth/logout'),
    onSettled: () => { setCsrf(null); queryClient.clear(); window.location.assign('/connexion'); },
  });
  const initials = (me.name || me.email).split(/[\s@.]+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  const onKey = (e: ReactKeyboardEvent) => {
    const els = [...(box.current?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? [])];
    const i = els.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape') { setOpen(false); box.current?.querySelector<HTMLElement>('button')?.focus(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); els[(i + 1) % els.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); els[(i - 1 + els.length) % els.length]?.focus(); }
  };
  return (
    <div ref={box} className="relative ml-auto" onKeyDown={onKey}>
      <button type="button" className="flex items-center gap-2 rounded-md px-1.5 py-1 hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-brand-500"
        aria-haspopup="menu" aria-expanded={open} aria-controls={`${id}-menu`} onClick={() => setOpen(!open)}>
        <span className="grid h-7 w-7 place-items-center rounded-full bg-shell text-[11px] font-semibold text-shell-ink" aria-hidden>{initials}</span>
        <span className="hidden text-left sm:block"><span className="block max-w-40 truncate text-sm leading-tight font-medium">{me.name}</span><span className="block text-[11px] leading-tight text-stone-500">{ROLE_LABEL[me.role] ?? me.role}</span></span>
        <ChevronDown className="h-4 w-4 text-stone-400" aria-hidden />
        <span className="sr-only">{t('Account menu')}</span>
      </button>
      {open && (
        <div id={`${id}-menu`} role="menu" aria-label={t('Account')} className="absolute right-0 z-40 mt-1 w-64 rounded-md border border-stone-200 bg-surface py-1 shadow-pop">
          <div className="border-b border-stone-100 px-3 py-2 text-xs text-stone-500">
            <div className="truncate font-medium text-stone-800">{me.email}</div>
            <div>{ROLE_LABEL[me.role]} · {t('2FA: {app}, {count} passkey(s)', { app: me.mfa.totp ? t('app') : t('no'), count: me.mfa.passkeys })}</div>
          </div>
          <button role="menuitem" className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-stone-50 focus:bg-stone-50 focus:outline-none" onClick={() => { setOpen(false); nav('/securite'); }}>
            <ShieldCheck className="h-4 w-4 text-stone-500" aria-hidden />{t('Two-factor authentication')}
          </button>
          <button role="menuitem" className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-stone-50 focus:bg-stone-50 focus:outline-none" onClick={() => { setOpen(false); nav('/securite#cles'); }}>
            <BadgeCheck className="h-4 w-4 text-stone-500" aria-hidden />{t('Passkeys')}
          </button>
          <ModeChoice />
          <button role="menuitem" className="flex w-full items-center gap-2 border-t border-stone-100 px-3 py-2 text-left text-sm text-red-700 hover:bg-red-50 focus:bg-red-50 focus:outline-none" onClick={() => logout.mutate()} disabled={logout.isPending}>
            <LogOut className="h-4 w-4" aria-hidden />{t('Sign out')}
          </button>
        </div>
      )}
    </div>
  );
}

const MODES: [Mode, string, typeof Sun][] = [['light', t('Light'), Sun], ['dark', t('Dark'), Moon], ['system', t('System'), Monitor]];
/** Light, dark or the system's mode, in the account menu. */
function ModeChoice() {
  const mode = useMode();
  return (
    <div className="border-t border-stone-100 px-3 py-2">
      <div className="mb-1.5 text-xs text-stone-500" id="mode-label">{t('Appearance')}</div>
      <div role="radiogroup" aria-labelledby="mode-label" className="flex rounded-md border border-line-strong/60 p-0.5">
        {MODES.map(([m, label, Icon]) => (
          <button key={m} role="radio" aria-checked={mode === m} onClick={() => setMode(m)}
            className={`inline-flex flex-1 items-center justify-center gap-1 rounded-[7px] px-1.5 py-1 text-xs transition-colors duration-150 ${mode === m ? 'bg-inverse font-semibold text-on-inverse' : 'text-stone-600 hover:text-stone-900'}`}>
            <Icon className="h-3.5 w-3.5" aria-hidden />{label}
          </button>
        ))}
      </div>
    </div>
  );
}
