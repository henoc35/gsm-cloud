import { ArrowRight, Clock, Mail } from 'lucide-react';
import { config } from '../config';
import { ContactForm } from '../components/ContactForm';
import { IconFor } from '../components/icons';
import { PageHeader } from '../components/PageHeader';
import { useI18n } from '../i18n/context';
import { pathFor } from '../routes';

/** Offre pour les hébergeurs, registrars et opérateurs multi-serveurs, avec formulaire de contact. */
export function Providers() {
  const { t, lang } = useI18n();
  const p = t.providers;
  return (
    <>
      <PageHeader kicker={p.kicker} title={p.title} lead={p.lead}>
        <div className="mt-9 flex flex-wrap gap-3">
          <a href="#contact" className="btn-light px-5 py-3 text-base">
            {p.ctaContact}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </a>
          <a href={pathFor('features', lang)} className="btn-ghost-dark px-5 py-3 text-base">
            {p.ctaFeatures}
          </a>
        </div>
      </PageHeader>

      <section className="container-page py-20" aria-labelledby="offre">
        <p className="eyebrow text-accent-text">{p.statusAvailable}</p>
        <h2 id="offre" className="mt-3 text-3xl font-bold sm:text-4xl">{p.includedTitle}</h2>
        <p className="mt-3 max-w-2xl text-stone-600">{p.includedLead}</p>
        <div className="mt-10 grid gap-px overflow-hidden rounded-2xl border border-stone-200 bg-stone-200 sm:grid-cols-2 lg:grid-cols-4">
          {p.included.map((f) => (
            <article key={f.id} className="bg-white p-6">
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-brand-50 text-accent-text">
                <IconFor id={f.id} />
              </span>
              <h3 className="mt-4 font-semibold">{f.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-stone-600">{f.text}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="border-y border-stone-200 bg-stone-100" aria-labelledby="preparation">
        <div className="container-page py-20">
          <p className="eyebrow inline-flex items-center gap-2 text-amber-800">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            {p.statusComing}
          </p>
          <h2 id="preparation" className="mt-3 text-3xl font-bold sm:text-4xl">{p.comingTitle}</h2>
          <p className="mt-3 max-w-2xl text-stone-600">{p.comingLead}</p>
          <ul className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {p.coming.map((f) => (
              <li key={f.id} className="flex flex-col rounded-2xl border border-dashed border-stone-400 bg-stone-50 p-6">
                <div className="flex items-start justify-between gap-3">
                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-stone-200 text-stone-600">
                    <IconFor id={f.id} />
                  </span>
                  <span className="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 font-mono text-[11px] font-medium uppercase tracking-wide text-amber-900">
                    {p.statusComing}
                  </span>
                </div>
                <h3 className="mt-4 font-semibold">{f.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-stone-600">{f.text}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="container-page py-20" aria-labelledby="etapes">
        <h2 id="etapes" className="text-3xl font-bold sm:text-4xl">{p.stepsTitle}</h2>
        <ol className="mt-10 grid gap-8 md:grid-cols-3">
          {p.steps.map((st, i) => (
            <li key={st.title} className="flex gap-4">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent font-mono text-sm font-semibold text-on-accent">
                {i + 1}
              </span>
              <div>
                <h3 className="font-semibold">{st.title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-stone-600">{st.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section id="contact" className="scroll-mt-4 bg-brand-900" aria-labelledby="contact-title">
        <div className="container-page grid gap-10 py-20 lg:grid-cols-[1fr_1.6fr]">
          <div className="text-brand-100">
            <h2 id="contact-title" className="text-3xl font-bold text-white sm:text-4xl">{p.form.title}</h2>
            <p className="mt-4 leading-relaxed">{p.form.lead}</p>
            <p className="mt-8 flex items-start gap-3 text-sm">
              <Mail className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
              <span>
                {p.form.directNote}{' '}
                <a href={`mailto:${config.contactEmail}`} className="font-semibold text-white underline hover:text-accent">
                  {config.contactEmail}
                </a>
                .
              </span>
            </p>
          </div>
          <ContactForm />
        </div>
      </section>
    </>
  );
}
