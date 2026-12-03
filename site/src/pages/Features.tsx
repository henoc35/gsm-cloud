import { Check } from 'lucide-react';
import { IconFor } from '../components/icons';
import { PageHeader } from '../components/PageHeader';
import { useI18n } from '../i18n/context';
import { CtaBand } from './Home';

export function Features() {
  const { t } = useI18n();
  const f = t.features;
  return (
    <>
      <PageHeader kicker={t.home.eyebrow} title={f.title} lead={f.lead} />
      <nav aria-label={f.title} className="sticky top-0 z-30 border-b border-stone-200 bg-stone-50/95 backdrop-blur">
        <ul className="container-page flex gap-1 overflow-x-auto py-2 text-sm">
          {f.groups.map((g) => (
            <li key={g.id}>
              <a href={`#${g.id}`} className="block whitespace-nowrap rounded-md px-3 py-1.5 text-stone-600 hover:bg-stone-200 hover:text-stone-900">
                {g.title}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <div className="container-page grid gap-6 py-16 md:grid-cols-2">
        {f.groups.map((g) => (
          <section key={g.id} id={g.id} className="scroll-mt-16 rounded-2xl border border-stone-200 bg-white p-7">
            <div className="flex items-center gap-3">
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-brand-50 text-accent-text">
                <IconFor id={g.id} />
              </span>
              <h2 className="text-xl font-bold">{g.title}</h2>
            </div>
            <p className="mt-3 text-stone-600">{g.intro}</p>
            <ul className="mt-5 space-y-2.5 text-sm">
              {g.items.map((it) => (
                <li key={it} className="flex gap-2.5">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
                  <span>{it}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <CtaBand />
    </>
  );
}
