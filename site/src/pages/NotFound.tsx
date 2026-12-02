import { useI18n } from '../i18n/context';
import { pathFor } from '../routes';

export function NotFound() {
  const { t, lang } = useI18n();
  return (
    <section className="container-page flex flex-col items-start py-24">
      <p className="font-display text-6xl font-semibold text-brand-700">{t.notFound.code}</p>
      <h1 className="mt-4 text-3xl font-bold">{t.notFound.title}</h1>
      <p className="mt-3 text-stone-600">{t.notFound.text}</p>
      <a href={pathFor('home', lang)} className="btn-primary mt-8">{t.notFound.back}</a>
    </section>
  );
}
