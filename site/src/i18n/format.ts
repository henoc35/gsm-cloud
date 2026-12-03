import type { Lang } from '../routes';

/** Deterministic formatting (same on server and browser) of a USD price. */
export function formatUsd(amount: number, lang: Lang): string {
  const fixed = Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
  return lang === 'fr' ? `${fixed.replace('.', ',')} $ US` : `$${fixed}`;
}
