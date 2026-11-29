import { ArrowRight } from 'lucide-react';
import { config, signupUrl } from '../config';
import { EditionCards } from '../components/EditionCards';
import { HeroIllustration } from '../components/HeroIllustration';
import { IconFor } from '../components/icons';
import { useI18n } from '../i18n/context';
import { pathFor } from '../routes';

export function Home() {
  const { t, lang } = useI18n();
  const h = t.home;
  return (
    <>
      <section className="relative overflow-hidden bg-stone-950 text-stone-300">
        <div className="grid-lines absolute inset-0" aria-hidden="true" />
        <div
          className="absolute -right-40 -top-40 h-[32rem] w-[32rem] rounded-full bg-brand-600/25 blur-3xl"
          aria-hidden="true"
        />
        <div className="container-page relative grid items-center gap-12 py-16 sm:py-24 lg:grid-cols-[1.1fr_1fr]">
          <div>
            <p className="eyebrow text-mint">{h.eyebrow}</p>
            <h1 className="mt-5 text-4xl font-bold leading-[1.08] text-white sm:text-6xl">
              {h.title} <span className="text-mint">{h.titleAccent}</span>
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed">{h.lead}</p>
            <div className="mt-9 flex flex-wrap gap-3">
              <a href={signupUrl} className="btn-light px-5 py-3 text-base">
                {t.common.tryCloud}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </a>
              <a href={config.repoUrl} rel="noopener" className="btn-ghost-dark px-5 py-3 text-base">
                {t.common.installFree}
              </a>
            </div>
            <p className="mt-5 font-mono text-xs text-stone-400">{h.heroNote}</p>
          </div>
          <div className="flex justify-center lg:justify-end">
            <HeroIllustration />
          </div>
        </div>
      </section>

      <section className="border-b border-stone-200 bg-white">
        <div className="container-page grid gap-10 py-16 lg:grid-cols-[1fr_1.2fr] lg:items-center">
          <div>
            <p className="eyebrow text-brand-700">{h.principleKicker}</p>
            <h2 className="mt-3 text-3xl font-bold sm:text-4xl">{h.principleTitle}</h2>
            <p className="mt-4 leading-relaxed text-stone-600">{h.principleText}</p>
          </div>
          <dl className="grid gap-4 sm:grid-cols-3">
            {h.principleStats.map((s) => (
              <div key={s.label} className="flex flex-col rounded-xl border border-stone-200 bg-stone-50 p-5">
                <dt className="text-sm text-stone-600">{s.label}</dt>
                <dd className="order-first whitespace-nowrap font-mono text-2xl font-semibold text-brand-700">{s.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className="container-page py-20">
        <h2 className="text-3xl font-bold sm:text-4xl">{h.highlightsTitle}</h2>
        <p className="mt-3 max-w-2xl text-stone-600">{h.highlightsLead}</p>
        <div className="mt-10 grid gap-px overflow-hidden rounded-2xl border border-stone-200 bg-stone-200 sm:grid-cols-2 lg:grid-cols-3">
          {h.highlights.map((f) => (
            <article key={f.id} className="bg-white p-7">
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
                <IconFor id={f.id} />
              </span>
              <h3 className="mt-4 text-lg font-semibold">{f.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-stone-600">{f.text}</p>
            </article>
          ))}
        </div>
        <a href={pathFor('features', lang)} className="mt-8 inline-flex items-center gap-2 font-semibold text-brand-700 hover:text-brand-900">
          {t.common.seeFeatures}
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </a>
      </section>

      <section className="border-t border-stone-200 bg-stone-100">
        <div className="container-page py-20">
          <h2 className="text-3xl font-bold sm:text-4xl">{h.editionsTitle}</h2>
          <p className="mt-3 max-w-2xl text-stone-600">{h.editionsLead}</p>
          <div className="mt-10">
            <EditionCards />
          </div>
          <p className="mt-4 text-xs text-stone-500">{t.common.taxNote}</p>
          <p className="mt-8 flex flex-col gap-2 border-t border-stone-200 pt-6 text-sm text-stone-700 sm:flex-row sm:items-center sm:gap-3">
            <span>{h.editionsProviders}</span>
            <a href={pathFor('providers', lang)} className="inline-flex shrink-0 items-center gap-1 font-semibold text-brand-700 hover:text-brand-900">
              {h.editionsProvidersLink}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </p>
        </div>
      </section>

      <CtaBand />
    </>
  );
}

export function CtaBand() {
  const { t } = useI18n();
  return (
    <section className="bg-brand-700">
      <div className="container-page flex flex-col items-start gap-6 py-14 md:flex-row md:items-center md:justify-between">
        <div>
          <h2 className="text-2xl font-bold text-white sm:text-3xl">{t.home.ctaTitle}</h2>
          <p className="mt-2 text-brand-100">{t.home.ctaText}</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <a href={signupUrl} className="btn-light px-5 py-3">{t.common.tryCloud}</a>
          <a href={config.repoUrl} rel="noopener" className="btn-ghost-dark px-5 py-3">{t.common.installFree}</a>
        </div>
      </div>
    </section>
  );
}
