import { config, loginUrl, signupUrl } from '../config';
import { useI18n } from '../i18n/context';
import { pathFor } from '../routes';
import { Logo } from './Logo';

export function Footer() {
  const { t, lang } = useI18n();
  const year = new Date().getFullYear(); // calculé au build (le pied de page n'est pas hydraté)
  const col = 'flex flex-col gap-2 text-sm';
  const a = 'text-stone-400 hover:text-white';
  return (
    <footer className="bg-stone-950 text-stone-400">
      <div className="container-page grid gap-10 py-14 sm:grid-cols-2 lg:grid-cols-4">
        <div className="sm:col-span-2 lg:col-span-1">
          <Logo dark />
          <p className="mt-4 max-w-xs text-sm">{t.footer.tagline}</p>
        </div>
        <div>
          <h2 className="eyebrow mb-3 text-stone-500">{t.footer.product}</h2>
          <ul className={col}>
            <li><a className={a} href={pathFor('features', lang)}>{t.nav.features}</a></li>
            <li><a className={a} href={pathFor('pricing', lang)}>{t.nav.pricing}</a></li>
            <li><a className={a} href={pathFor('selfHosted', lang)}>{t.nav.selfHosted}</a></li>
            <li><a className={a} href={pathFor('security', lang)}>{t.nav.security}</a></li>
            <li><a className={a} href={pathFor('providers', lang)}>{t.nav.providers}</a></li>
          </ul>
        </div>
        <div>
          <h2 className="eyebrow mb-3 text-stone-500">{t.footer.resources}</h2>
          <ul className={col}>
            <li><a className={a} href={config.repoUrl} rel="noopener">{t.footer.sourceCode}</a></li>
            <li><a className={a} href={loginUrl}>{t.nav.login}</a></li>
            <li><a className={a} href={signupUrl}>{t.nav.signup}</a></li>
          </ul>
        </div>
        <div>
          <h2 className="eyebrow mb-3 text-stone-500">{t.footer.legal}</h2>
          <ul className={col}>
            <li><a className={a} href={pathFor('legal', lang)}>{t.footer.legalNotice}</a></li>
            <li><a className={a} href={pathFor('privacy', lang)}>{t.footer.privacy}</a></li>
            <li><a className={a} href={`mailto:${config.contactEmail}`}>{t.footer.contact}</a></li>
          </ul>
        </div>
      </div>
      <div className="border-t border-white/10">
        <p className="container-page py-6 text-xs text-stone-500">
          © {year} {t.footer.rights}
        </p>
      </div>
    </footer>
  );
}
