import { ArrowRight, TriangleAlert } from 'lucide-react';
import { config, installCommand, signupUrl } from '../config';
import { Island } from '../components/Island';
import { PageHeader } from '../components/PageHeader';
import { useI18n } from '../i18n/context';

export function SelfHosted() {
  const { t } = useI18n();
  const s = t.selfHosted;
  return (
    <>
      <PageHeader kicker={t.editions.selfHosted.badge} title={s.title} lead={s.lead}>
        <div className="mt-8 max-w-2xl">
          <p className="eyebrow mb-2 text-stone-400">{s.commandLabel}</p>
          <Island name="copy-command" props={{ command: installCommand, copy: s.copy, copied: s.copied }} />
          <p className="mt-3 flex items-start gap-2 rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-sm text-amber-200">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            {s.commandWarning}
          </p>
        </div>
      </PageHeader>

      <section className="container-page grid gap-12 py-16 lg:grid-cols-2">
        <div>
          <h2 className="text-2xl font-bold">{s.requirementsTitle}</h2>
          <ul className="mt-6 space-y-4">
            {s.requirements.map((r) => (
              <li key={r.title} className="rounded-xl border border-stone-200 bg-white p-5">
                <h3 className="font-semibold">{r.title}</h3>
                <p className="mt-1 text-sm text-stone-600">{r.text}</p>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h2 className="text-2xl font-bold">{s.stepsTitle}</h2>
          <ol className="mt-6 space-y-4">
            {s.steps.map((st, i) => (
              <li key={st.title} className="flex gap-4">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent font-mono text-sm font-semibold text-on-accent">
                  {i + 1}
                </span>
                <div>
                  <h3 className="font-semibold">{st.title}</h3>
                  <p className="mt-1 text-sm text-stone-600">{st.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="container-page pb-20">
        <div className="flex flex-col gap-6 rounded-2xl border border-stone-200 bg-white p-8 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="text-xl font-bold">{s.repoTitle}</h2>
            <p className="mt-2 text-stone-600">{s.repoText}</p>
            <p className="mt-1 font-mono text-xs text-stone-500">{config.repoUrl.replace('https://', '')}</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <a href={config.repoUrl} rel="noopener" className="btn-primary">{s.repoCta}</a>
          </div>
        </div>
        <p className="mt-6 text-sm text-stone-600">
          {s.preferCloud}{' '}
          <a href={signupUrl} className="inline-flex items-center gap-1 font-semibold text-accent-text hover:text-brand-900">
            {t.common.tryCloud}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </p>
      </section>
    </>
  );
}
