import { useState } from 'react';
import { cloudMonthlyPrice, config } from '../config';
import { formatUsd } from '../i18n/format';
import type { Lang } from '../routes';

export interface PriceCalculatorProps {
  lang: Lang;
  title: string;
  label: string;
  result: string;
  included: string;
  extraNone: string;
  /** « {n} » est remplacé par le nombre de serveurs supplémentaires. */
  extraSome: string;
  taxNote: string;
}

/** Îlot interactif : seul composant de la page Tarifs hydraté par React. */
export function PriceCalculator(p: PriceCalculatorProps) {
  const [servers, setServers] = useState<number>(config.pricing.includedServers);
  // Identifiant fixe (pas useId) : l'îlot est hydraté hors de l'arbre rendu au build.
  const id = 'cloud-servers';
  const extra = Math.max(0, servers - config.pricing.includedServers);
  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-7 shadow-sm">
      <h2 className="text-xl font-bold">{p.title}</h2>
      <label htmlFor={id} className="mt-5 block text-sm font-medium text-stone-700">
        {p.label} : <span className="font-mono text-stone-900">{servers}</span>
      </label>
      <input
        id={id}
        type="range"
        min={1}
        max={50}
        value={servers}
        onChange={(e) => setServers(Number(e.target.value))}
        className="mt-3 w-full accent-brand-600"
      />
      <p className="mt-6 flex items-baseline gap-2" aria-live="polite">
        <span className="text-4xl font-bold text-stone-900">{formatUsd(cloudMonthlyPrice(servers), p.lang)}</span>
        <span className="text-sm text-stone-500">{p.result}</span>
      </p>
      <p className="mt-2 font-mono text-xs text-stone-500">
        {p.included} {extra > 0 ? p.extraSome.replace('{n}', String(extra)) : p.extraNone}
      </p>
      <p className="mt-4 text-xs text-stone-500">{p.taxNote}</p>
    </div>
  );
}
