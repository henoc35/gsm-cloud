import { ArrowRight, Check } from 'lucide-react';
import { config, signupUrl } from '../config';
import { useI18n } from '../i18n/context';
import { pathFor } from '../routes';

/** Cartes des éditions. `withProviders` ajoute la troisième carte « Hébergeurs » (page Tarifs). */
export function EditionCards({ withProviders = false }: { withProviders?: boolean }) {
  const { t, lang } = useI18n();
  const e = t.editions;
  return (
    <div className={`grid gap-6 md:grid-cols-2 ${withProviders ? 'lg:grid-cols-3' : ''}`}>
      <article className="flex flex-col rounded-2xl border border-stone-200 bg-white p-7 shadow-sm">
        <p className="eyebrow text-accent-text">{e.selfHosted.badge}</p>
        <h3 className="mt-3 text-2xl font-bold">{e.selfHosted.name}</h3>
        <p className="mt-2 text-stone-600">{e.selfHosted.description}</p>
        <p className="mt-6 flex items-baseline gap-2">
          <span className="text-4xl font-bold text-stone-900">{e.selfHosted.price}</span>
          <span className="text-sm text-stone-500">{e.selfHosted.priceNote}</span>
        </p>
        <ul className="mt-6 flex-1 space-y-2.5 text-sm">
          {e.selfHosted.points.map((pt) => (
            <li key={pt} className="flex gap-2.5">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
              {pt}
            </li>
          ))}
        </ul>
        <a href={config.repoUrl} rel="noopener" className="btn-secondary mt-8">
          {t.common.installFree}
        </a>
      </article>

      <article className="relative flex flex-col overflow-hidden rounded-2xl bg-brand-900 p-7 text-brand-100 shadow-lg">
        <div className="grid-lines absolute inset-0" aria-hidden="true" />
        <div className="relative flex flex-1 flex-col">
          <p className="eyebrow text-accent">{e.cloud.badge}</p>
          <h3 className="mt-3 text-2xl font-bold text-white">{e.cloud.name}</h3>
          <p className="mt-2 text-brand-100">{e.cloud.description}</p>
          <p className="mt-6">
            <span className="text-4xl font-bold text-white">{e.cloud.price}</span>{' '}
            <span className="text-sm text-brand-100">{e.cloud.priceNote}</span>
          </p>
          <ul className="mt-6 flex-1 space-y-2.5 text-sm">
            {e.cloud.points.map((pt) => (
              <li key={pt} className="flex gap-2.5">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                {pt}
              </li>
            ))}
          </ul>
          <a href={signupUrl} className="btn-light mt-8">
            {t.common.tryCloud}
          </a>
        </div>
      </article>

      {withProviders && (
        <article className="flex flex-col rounded-2xl border border-stone-200 bg-white p-7 shadow-sm md:col-span-2 lg:col-span-1">
          <p className="eyebrow text-accent-text">{e.providers.badge}</p>
          <h3 className="mt-3 text-2xl font-bold">{e.providers.name}</h3>
          <p className="mt-2 text-stone-600">{e.providers.description}</p>
          <p className="mt-6 flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="text-4xl font-bold text-stone-900">{e.providers.price}</span>
            <span className="text-sm text-stone-500">{e.providers.priceNote}</span>
          </p>
          <ul className="mt-6 flex-1 space-y-2.5 text-sm">
            {e.providers.points.map((pt) => (
              <li key={pt} className="flex gap-2.5">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
                {pt}
              </li>
            ))}
          </ul>
          <a href={pathFor('providers', lang)} className="btn-primary mt-8">
            {e.providers.cta}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </a>
        </article>
      )}
    </div>
  );
}
