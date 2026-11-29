import { EditionCards } from '../components/EditionCards';
import { PageHeader } from '../components/PageHeader';
import { Island } from '../components/Island';
import type { PriceCalculatorProps } from '../components/PriceCalculator';
import { useI18n } from '../i18n/context';

export function Pricing() {
  const { t, lang } = useI18n();
  const p = t.pricing;
  const calc: PriceCalculatorProps = {
    lang,
    title: p.calcTitle,
    label: p.calcLabel,
    result: p.calcResult,
    included: p.calcIncluded,
    extraNone: p.calcExtraNone,
    extraSome: p.calcExtraSome,
    taxNote: t.common.taxNote,
  };
  return (
    <>
      <PageHeader title={p.title} lead={p.lead} />
      <section className="container-page py-16">
        <EditionCards withProviders />
        <p className="mt-4 text-xs text-stone-500">{t.common.taxNote}</p>
      </section>
      <section className="container-page grid gap-10 pb-20 lg:grid-cols-[1fr_1.4fr]">
        <div>
          <Island name="price-calculator" props={calc} />
        </div>
        <div>
          <h2 className="text-2xl font-bold">{p.faqTitle}</h2>
          <div className="mt-6 divide-y divide-stone-200 rounded-2xl border border-stone-200 bg-white">
            {p.faq.map((item) => (
              <details key={item.q} className="group p-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold text-stone-900 [&::-webkit-details-marker]:hidden">
                  {item.q}
                  <span className="font-mono text-brand-600 transition-transform group-open:rotate-45" aria-hidden="true">+</span>
                </summary>
                <p className="mt-3 leading-relaxed text-stone-600">{item.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
