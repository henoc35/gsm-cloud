import { Layout } from './components/Layout';
import { I18nContext, type I18nValue } from './i18n/context';
import { Features } from './pages/Features';
import { Home } from './pages/Home';
import { NotFound } from './pages/NotFound';
import { Placeholder } from './pages/Placeholder';
import { Pricing } from './pages/Pricing';
import { Providers } from './pages/Providers';
import { Security } from './pages/Security';
import { SelfHosted } from './pages/SelfHosted';

function Page({ page }: { page: I18nValue['page'] }) {
  switch (page) {
    case 'home': return <Home />;
    case 'features': return <Features />;
    case 'pricing': return <Pricing />;
    case 'selfHosted': return <SelfHosted />;
    case 'security': return <Security />;
    case 'providers': return <Providers />;
    case 'legal': return <Placeholder kind="legal" />;
    case 'privacy': return <Placeholder kind="privacy" />;
    default: return <NotFound />;
  }
}

export function App(props: I18nValue) {
  return (
    <I18nContext.Provider value={props}>
      <Layout>
        <Page page={props.page} />
      </Layout>
    </I18nContext.Provider>
  );
}
