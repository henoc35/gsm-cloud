import { lazy, StrictMode, Suspense, type ComponentType, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router';
import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import '@fontsource/bai-jamjuree/600.css';
import '@fontsource-variable/gantari/wght.css';
import '@fontsource-variable/azeret-mono/wght.css';
import './index.css';
import { bootMode } from './theme';
import { ApiError, get, queryClient, setCsrf, type MeAnswer } from './api';
import { MeCtx, useMe } from './auth';
import { Loading, ToastProvider } from './components/ui';
import { Shell } from './components/Shell';
import { t } from './i18n';

// Route-level code splitting: the sign-in screen and the shell do not pay for every page.
const page = <K extends string>(load: () => Promise<Record<K, ComponentType<any>>>, name: K) => lazy(() => load().then((m) => ({ default: m[name] })));
const LoginPage = page(() => import('./pages/Login'), 'LoginPage');
const EnrolPage = page(() => import('./pages/Security'), 'EnrolPage');
const SecurityPage = page(() => import('./pages/Security'), 'SecurityPage');
const DashboardPage = page(() => import('./pages/Dashboard'), 'DashboardPage');
const CustomersPage = page(() => import('./pages/Customers'), 'CustomersPage');
const CustomerPage = page(() => import('./pages/Customer'), 'CustomerPage');
const SubscriptionsPage = page(() => import('./pages/Billing'), 'SubscriptionsPage');
const InvoicesPage = page(() => import('./pages/Billing'), 'InvoicesPage');
const InvoicePage = page(() => import('./pages/Billing'), 'InvoicePage');
const PaymentsPage = page(() => import('./pages/Billing'), 'PaymentsPage');
const ServersPage = page(() => import('./pages/Fleet'), 'ServersPage');
const PanelsPage = page(() => import('./pages/Fleet'), 'PanelsPage');
const LicencesPage = page(() => import('./pages/Licences'), 'LicencesPage');
const AlertsPage = page(() => import('./pages/Ops'), 'AlertsPage');
const AuditPage = page(() => import('./pages/Ops'), 'AuditPage');
const StaffPage = page(() => import('./pages/Staff'), 'StaffPage');
const SettingsPage = page(() => import('./pages/Settings'), 'SettingsPage');

function OwnerOnly({ children }: { children: ReactNode }) {
  const me = useMe();
  if (me.role !== 'owner') return <div className="card p-6 text-sm text-stone-600">{t('This page is reserved for the console owner.')}</div>;
  return <>{children}</>;
}

function App() {
  const loc = useLocation();
  const meQ = useQuery<MeAnswer | null>({
    queryKey: ['me'],
    queryFn: async () => {
      try { const r = await get<MeAnswer>('/auth/me'); setCsrf(r.csrf); return r; }
      catch (e) { if (e instanceof ApiError && e.status === 401) { setCsrf(null); return null; } throw e; }
    },
    retry: false, staleTime: 60_000,
  });
  if (meQ.isLoading) return <div className="mx-auto max-w-md p-8"><Loading /></div>;
  if (meQ.error) return <div className="mx-auto max-w-md p-8 text-sm text-red-800" role="alert">{(meQ.error as Error).message}</div>;
  const me = meQ.data?.staff;
  const stage = meQ.data?.stage ?? (me && !me.mfa?.totp && !(me.mfa?.passkeys > 0) ? 'enrol' : 'full');

  // Signed out, or e-mail code verified with the second factor still pending (e.g. after a reload).
  if (!me || stage === 'mfa') {
    const resume = me && stage === 'mfa' ? { email: me.email, methods: [...(me.mfa.totp ? ['totp'] : []), ...(me.mfa.passkeys > 0 ? ['passkey'] : [])] } : undefined;
    return (
      <Suspense fallback={null}>
        <Routes>
          <Route path="/connexion" element={<LoginPage resume={resume} />} />
          <Route path="*" element={<Navigate to={`/connexion?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />} />
        </Routes>
      </Suspense>
    );
  }
  // A second factor is mandatory for every staff member: enrol before anything else.
  if (stage === 'enrol') {
    return <MeCtx.Provider value={me}><Suspense fallback={null}><EnrolPage /></Suspense></MeCtx.Provider>;
  }
  return (
    <MeCtx.Provider value={me}>
      <Shell>
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/connexion" element={<Navigate to={new URLSearchParams(loc.search).get('next') || '/'} replace />} />
            <Route path="/" element={<DashboardPage />} />
            <Route path="/clients" element={<CustomersPage />} />
            <Route path="/clients/:id/:tab?" element={<CustomerPage />} />
            <Route path="/abonnements" element={<SubscriptionsPage />} />
            <Route path="/factures" element={<InvoicesPage />} />
            <Route path="/factures/:id" element={<InvoicePage />} />
            <Route path="/paiements" element={<PaymentsPage />} />
            <Route path="/serveurs" element={<ServersPage />} />
            <Route path="/panneaux" element={<PanelsPage />} />
            <Route path="/licences" element={<LicencesPage />} />
            <Route path="/alertes" element={<AlertsPage />} />
            <Route path="/audit" element={<AuditPage />} />
            <Route path="/equipe" element={<OwnerOnly><StaffPage /></OwnerOnly>} />
            <Route path="/parametres" element={<SettingsPage />} />
            <Route path="/securite" element={<SecurityPage />} />
            <Route path="*" element={<div className="card p-6 text-sm text-stone-600">{t('Page not found.')} <a className="text-brand-700 underline" href="/">{t('Back to the dashboard')}</a></div>} />
          </Routes>
        </Suspense>
      </Shell>
    </MeCtx.Provider>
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
