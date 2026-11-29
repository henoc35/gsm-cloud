import type { Lang } from '../routes';

/** Formatage déterministe (identique serveur / navigateur) d'un prix en USD. */
export function formatUsd(amount: number, lang: Lang): string {
  const fixed = Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
  return lang === 'fr' ? `${fixed.replace('.', ',')} $ US` : `$${fixed}`;
}
