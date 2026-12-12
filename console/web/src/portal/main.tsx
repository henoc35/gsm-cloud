import { StrictMode, useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, NavLink, Route, Routes, useLocation } from 'react-router';
import { QueryClientProvider, useMutation, useQuery } from '@tanstack/react-query';
import { FileText, HardDrive, LayoutDashboard, LogOut, Menu, PanelLeft, UserRound, X } from 'lucide-react';
import '@fontsource/bai-jamjuree/600.css';
import '@fontsource-variable/gantari/wght.css';
import '@fontsource-variable/azeret-mono/wght.css';
import '../index.css';
import { bootMode } from '../theme';
import { ApiError, queryClient } from '../api';
import { Loading, ToastProvider } from '../components/ui';
import { t } from '../i18n';
import { pget, ppost, setPortalCsrf, type PortalMe } from './api';
import { ServerPage } from './fleet';
import { AccountPage, HomePage, InvoicesPage, LoginPage, ServersPage, SignupPage } from './pages';

export function usePortalMe() {
  return useQuery<PortalMe | null>({
    queryKey: ['portal-me'],
    queryFn: async () => {
      try { const r = await pget<PortalMe>('/me'); setPortalCsrf(r.csrf); return r; }
      catch (e) { if (e instanceof ApiError && e.status === 401) { setPortalCsrf(null); return null; } throw e; }
    },
    retry: false, staleTime: 30_000,
  });
}

const COLLAPSE_KEY = 'nvc.sidebar.collapsed';

/** Side menu in the manner of Claude: icons and labels, collapsible to icons on a computer, a drawer on a phone. */
function AppShell({ me, children }: { me: PortalMe; children: ReactNode }) {
  const loc = useLocation();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSE_KEY) === '1');
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [loc.pathname]);
  useEffect(() => { localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0'); }, [collapsed]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [open]);
  const logout = useMutation({
    mutationFn: () => ppost('/logout'),
    onSettled: () => { setPortalCsrf(null); queryClient.clear(); location.assign('/login'); },
  });
  const items = [
    { to: '/app', end: true, label: t('Overview'), icon: LayoutDashboard },
    { to: '/app/serveurs', label: t('Servers'), icon: HardDrive },
    { to: '/app/factures', label: t('Invoices'), icon: FileText },
    { to: '/app/compte', label: t('Account'), icon: UserRound },
  ];
  const initials = me.customer.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');
  const narrow = collapsed && !open;
  const link = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 ${narrow ? 'justify-center' : ''} ${isActive ? 'bg-brand-600 font-semibold text-brand-ink' : 'text-shell-muted hover:bg-white/10 hover:text-shell-ink'}`;

  const sidebar = (
    <div className="flex h-full flex-col bg-shell px-2.5 py-3 text-shell-ink">
      <div className={`mb-4 flex items-center gap-2 px-1 ${narrow ? 'flex-col' : ''}`}>
        <a href="/app" className="flex min-w-0 items-center" aria-label="Navirack Cloud">
          {narrow ? <img src="/favicon.svg" alt="" className="h-7 w-7" /> : <img src="/brand/navirack-proue-logo-sombre.svg" alt="Navirack Cloud" className="h-7 w-auto" />}
        </a>
        <button type="button" className={`hidden rounded-md p-1.5 text-shell-muted hover:bg-white/10 hover:text-shell-ink focus-visible:outline-2 focus-visible:outline-brand-500 lg:inline-flex ${narrow ? '' : 'ml-auto'}`}
          onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? t('Expand the menu') : t('Collapse the menu')} title={collapsed ? t('Expand the menu') : t('Collapse the menu')} aria-expanded={!collapsed}>
          <PanelLeft className="h-4 w-4" aria-hidden />
        </button>
        <button type="button" className="ml-auto rounded-md p-1.5 text-shell-muted hover:bg-white/10 lg:hidden" onClick={() => setOpen(false)} aria-label={t('Close the menu')}><X className="h-5 w-5" aria-hidden /></button>
      </div>
      <nav aria-label={t('Customer area')} className="space-y-1">
        {items.map((i) => (
          <NavLink key={i.to} to={i.to} end={i.end} className={link} title={narrow ? i.label : undefined} aria-label={narrow ? i.label : undefined}>
            <i.icon className="h-4 w-4 shrink-0" aria-hidden />{!narrow && <span className="truncate">{i.label}</span>}
          </NavLink>
        ))}
      </nav>
      <div className="mt-auto border-t border-white/10 pt-3">
        <div className={`flex items-center gap-2.5 px-1 ${narrow ? 'flex-col' : ''}`}>
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-600 text-xs font-semibold text-brand-ink" aria-hidden title={narrow ? me.customer.email : undefined}>{initials || '?'}</span>
          {!narrow && (
            <div className="min-w-0 flex-1 leading-tight">
              <div className="truncate text-sm font-medium">{me.customer.name}</div>
              <div className="truncate text-xs text-shell-muted">{me.customer.email}</div>
            </div>
          )}
          <button type="button" className="rounded-md p-1.5 text-shell-muted hover:bg-white/10 hover:text-shell-ink focus-visible:outline-2 focus-visible:outline-brand-500"
            onClick={() => logout.mutate()} aria-label={t('Sign out')} title={t('Sign out')}>
            <LogOut className="h-4 w-4" aria-hidden />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-stone-50 lg:flex">
      <aside className={`sticky top-0 hidden h-screen shrink-0 transition-[width] duration-200 ease-out lg:block ${collapsed ? 'w-16' : 'w-60'}`}>{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label={t('Menu')}>
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-64 shadow-pop">{sidebar}</div>
        </div>
      )}
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-40 flex items-center gap-3 bg-shell px-3 py-2 text-shell-ink lg:hidden">
          <button type="button" className="rounded-md p-1.5 text-shell-muted hover:bg-white/10" onClick={() => setOpen(true)} aria-label={t('Open the menu')} aria-expanded={open}><Menu className="h-5 w-5" aria-hidden /></button>
          <img src="/brand/navirack-proue-logo-sombre.svg" alt="Navirack Cloud" className="h-6 w-auto" />
        </header>
        {me.customer.status === 'suspended' && (
          <div className="border-b border-red-200 bg-red-50 px-4 py-2 text-center text-sm text-red-800" role="alert">
            {t('Your account is suspended: your sites keep running, but changes are blocked until the open invoices are paid.')}
          </div>
        )}
        <main className="mx-auto max-w-5xl px-4 py-6 lg:px-8 lg:py-8">{children}</main>
      </div>
    </div>
  );
}

function App() {
  const loc = useLocation();
  const meQ = usePortalMe();
  if (meQ.isLoading) return <div className="mx-auto max-w-md p-8"><Loading /></div>;
  if (meQ.error) return <div className="mx-auto max-w-md p-8 text-sm text-red-800" role="alert">{(meQ.error as Error).message}</div>;
  const me = meQ.data;
  if (!me) {
    return (
      <Routes>
        <Route path="/signup" element={<SignupPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="*" element={<Navigate to={`/login?next=${encodeURIComponent(loc.pathname)}`} replace />} />
      </Routes>
    );
  }
  const next = new URLSearchParams(loc.search).get('next');
  const after = next && next.startsWith('/app') ? next : '/app';
  return (
    <Routes>
      <Route path="/signup" element={<Navigate to="/app" replace />} />
      <Route path="/login" element={<Navigate to={after} replace />} />
      <Route path="/app" element={<AppShell me={me}><HomePage me={me} /></AppShell>} />
      <Route path="/app/serveurs" element={<AppShell me={me}><ServersPage me={me} /></AppShell>} />
      <Route path="/app/serveurs/:id" element={<AppShell me={me}><ServerPage /></AppShell>} />
      <Route path="/app/factures" element={<AppShell me={me}><InvoicesPage /></AppShell>} />
      <Route path="/app/compte" element={<AppShell me={me}><AccountPage me={me} /></AppShell>} />
      <Route path="*" element={<Navigate to="/app" replace />} />
    </Routes>
  );
}

bootMode();
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <BrowserRouter><App /></BrowserRouter>
      </ToastProvider>
    </QueryClientProvider>
  </StrictMode>,
);
