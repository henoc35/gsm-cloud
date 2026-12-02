import { config } from '../config';
import { IconFor } from '../components/icons';
import { PageHeader } from '../components/PageHeader';
import { useI18n } from '../i18n/context';

export function Security() {
  const { t } = useI18n();
  const s = t.security;
  return (
    <>
      <PageHeader title={s.title} lead={s.lead} />
      <section className="container-page py-16">
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {s.principles.map((pr) => (
            <article key={pr.id} className="rounded-2xl border border-stone-200 bg-white p-6">
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-brand-50 text-accent-text">
                <IconFor id={pr.id} />
              </span>
              <h2 className="mt-4 text-lg font-semibold">{pr.title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-stone-600">{pr.text}</p>
            </article>
          ))}
        </div>
        <div className="mt-12 rounded-2xl bg-stone-900 p-8 text-stone-300">
          <h2 className="text-xl font-bold text-white">{s.reportTitle}</h2>
          <p className="mt-2">
            {s.reportText}{' '}
            <a href={`mailto:${config.contactEmail}`} className="font-mono text-accent underline underline-offset-4">
              {config.contactEmail}
            </a>
          </p>
        </div>
      </section>
    </>
  );
}
