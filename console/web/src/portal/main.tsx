import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, NavLink, Route, Routes, useLocation } from 'react-router';
import { QueryClientProvider, useMutation, useQuery } from '@tanstack/react-query';
import { FileText, HardDrive, LayoutDashboard, LogOut, UserRound } from 'lucide-react';
import '@fontsource/bai-jamjuree/600.css';
import '@fontsource-variable/gantari/wght.css';
import '@fontsource-variable/azeret-mono/wght.css';
import '../index.css';
import { bootMode } from '../theme';
import { ApiError, queryClient } from '../api';
import { Loading, ToastProvider } from '../components/ui';
import { t } from '../i18n';
import { pget, ppost, setPortalCsrf, type PortalMe } from './api';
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

function AppShell({ me, children }: { me: PortalMe; children: ReactNode }) {
  const logout = useMutation({
    mutationFn: () => ppost('/logout'),
    onSettled: () => { setPortalCsrf(null); queryClient.clear(); location.assign('/login'); },
  });
  const link = ({ isActive }: { isActive: boolean }) =>
    `inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 ${isActive ? 'bg-brand-600 font-semibold text-brand-ink' : 'text-shell-muted hover:text-shell-ink'}`;
  return (
    <div className="min-h-screen bg-stone-50">
      <header className="bg-shell text-shell-ink">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <a href="/app" className="shrink-0"><img src="/brand/navirack-proue-logo-sombre.svg" alt="Navirack Cloud" className="h-7 w-auto" /></a>
          <nav aria-label={t('Customer area')} className="order-3 flex w-full gap-1 overflow-x-auto sm:order-none sm:w-auto">
            <NavLink to="/app" end className={link}><LayoutDashboard className="h-4 w-4" aria-hidden />{t('Overview')}</NavLink>
            <NavLink to="/app/serveurs" className={link}><HardDrive className="h-4 w-4" aria-hidden />{t('Servers')}</NavLink>
            <NavLink to="/app/factures" className={link}><FileText className="h-4 w-4" aria-hidden />{t('Invoices')}</NavLink>
            <NavLink to="/app/compte" className={link}><UserRound className="h-4 w-4" aria-hidden />{t('Account')}</NavLink>
          </nav>
          <div className="ml-auto flex items-center gap-3 text-sm">
            <span className="hidden max-w-48 truncate text-shell-muted md:inline">{me.customer.email}</span>
            <button type="button" className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-shell-muted hover:text-shell-ink focus-visible:outline-2 focus-visible:outline-brand-500" onClick={() => logout.mutate()}>
              <LogOut className="h-4 w-4" aria-hidden />{t('Sign out')}
            </button>
          </div>
        </div>
      </header>
      {me.customer.status === 'suspended' && (
        <div className="border-b border-red-200 bg-red-50 px-4 py-2 text-center text-sm text-red-800" role="alert">
          {t('Your account is suspended: your sites keep running, but changes are blocked until the open invoices are paid.')}
        </div>
      )}
      <main className="mx-auto max-w-5xl px-4 py-6">{children}</main>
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
