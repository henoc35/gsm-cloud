import { renderToString } from 'react-dom/server';
import { App } from './App';
import { config, siteUrl } from './config';
import en from './i18n/en';
import fr from './i18n/fr';
import { indexedPages, langs, pathFor, type Lang, type PageId } from './routes';

const dicts = { fr, en };

export { config, siteUrl, indexedPages, langs, pathFor };

export function render(page: PageId, lang: Lang) {
  const t = dicts[lang];
  const html = renderToString(<App lang={lang} page={page} t={t} />);
  const meta = t.meta[page];
  return { html, title: meta.title, description: meta.description, locale: t.locale };
}
