import { TriangleAlert } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { useI18n } from '../i18n/context';

/** Mentions légales / confidentialité : structure seulement, AUCUN texte juridique inventé. */
export function Placeholder({ kind }: { kind: 'legal' | 'privacy' }) {
  const { t } = useI18n();
  const d = t[kind];
  return (
    <>
      <PageHeader title={d.title} />
      <section className="container-page max-w-3xl py-16">
        <p role="note" className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-5 text-amber-900">
          <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <span>
            <strong className="font-semibold">{t.common.toComplete}.</strong> {d.notice}
          </span>
        </p>
        {kind === 'privacy' && <p className="mt-6 text-stone-700">{t.privacy.siteNote}</p>}
        <div className="mt-10 space-y-8">
          {d.sections.map((title) => (
            <section key={title}>
              <h2 className="text-xl font-bold">{title}</h2>
              <p className="mt-2 font-mono text-sm text-stone-500">[{t.common.toComplete}]</p>
            </section>
          ))}
        </div>
      </section>
    </>
  );
}
