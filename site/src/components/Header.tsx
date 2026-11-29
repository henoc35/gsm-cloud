import { Menu } from 'lucide-react';
import { loginUrl, signupUrl } from '../config';
import { useI18n } from '../i18n/context';
import { pathFor, type Lang, type PageId } from '../routes';
import { Logo } from './Logo';

export function Header() {
  const { t, lang, page } = useI18n();
  const other: Lang = lang === 'fr' ? 'en' : 'fr';
  const links: { id: PageId; label: string }[] = [
    { id: 'features', label: t.nav.features },
    { id: 'pricing', label: t.nav.pricing },
    { id: 'selfHosted', label: t.nav.selfHosted },
    { id: 'security', label: t.nav.security },
    { id: 'providers', label: t.nav.providers },
  ];
  const linkCls = (id: PageId) =>
    `rounded-md px-3 py-2 text-sm font-medium transition-colors ${
      page === id ? 'text-white' : 'text-stone-300 hover:text-white'
    }`;
  const langSwitch = (
    <a
      href={pathFor(page, other)}
      hrefLang={other}
      lang={other}
      title={t.nav.switchLabel}
      className="rounded-md px-2.5 py-2 font-mono text-xs font-medium uppercase text-stone-300 hover:text-white"
    >
      <span aria-hidden="true">{other}</span>
      <span className="sr-only">{t.nav.switchTo}</span>
    </a>
  );

  return (
    <header className="border-b border-white/10 bg-stone-950">
      <a
        href="#contenu"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-white focus:px-3 focus:py-2 focus:text-stone-900"
      >
        {t.nav.skip}
      </a>
      <div className="container-page flex h-16 items-center justify-between gap-4">
        <a href={pathFor('home', lang)}>
          <Logo dark />
        </a>

        <nav aria-label={t.nav.main} className="hidden items-center gap-1 lg:flex">
          {links.map((l) => (
            <a key={l.id} href={pathFor(l.id, lang)} className={linkCls(l.id)} aria-current={page === l.id ? 'page' : undefined}>
              {l.label}
            </a>
          ))}
        </nav>

        <div className="hidden items-center gap-2 lg:flex">
          {langSwitch}
          <a href={loginUrl} className="rounded-md px-3 py-2 text-sm font-medium text-stone-200 hover:text-white">
            {t.nav.login}
          </a>
          <a href={signupUrl} className="btn-light">
            {t.nav.signup}
          </a>
        </div>

        {/* Menu mobile : <details> fonctionne même sans JavaScript. */}
        <details className="group relative lg:hidden">
          <summary className="flex cursor-pointer list-none items-center gap-2 rounded-md border border-white/15 px-3 py-2 text-sm font-medium text-white [&::-webkit-details-marker]:hidden">
            <Menu className="h-4 w-4" aria-hidden="true" />
            {t.nav.menu}
          </summary>
          <div className="absolute right-0 z-40 mt-2 w-64 rounded-xl border border-white/10 bg-stone-900 p-2 shadow-2xl">
            <nav aria-label={t.nav.main} className="flex flex-col">
              {links.map((l) => (
                <a key={l.id} href={pathFor(l.id, lang)} className={linkCls(l.id)} aria-current={page === l.id ? 'page' : undefined}>
                  {l.label}
                </a>
              ))}
            </nav>
            <div className="mt-2 flex flex-col gap-2 border-t border-white/10 pt-3">
              <a href={loginUrl} className="btn-ghost-dark">
                {t.nav.login}
              </a>
              <a href={signupUrl} className="btn-light">
                {t.nav.signup}
              </a>
              <div className="text-center">{langSwitch}</div>
            </div>
          </div>
        </details>
      </div>
    </header>
  );
}
