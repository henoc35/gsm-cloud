/** Display time zone (UTC+0, no DST). UTC is shown on hover. */
export const DISPLAY_TZ = 'Africa/Abidjan';

const NBSP = ' ';
/** Currencies without minor units in display (cents are still the stored unit: 650000 → 6 500 F CFA). */
const ZERO_DECIMAL = new Set(['XOF', 'XAF', 'JPY', 'GNF', 'RWF']);
const SUFFIX: Record<string, string> = { USD: `$${NBSP}US`, XOF: `F${NBSP}CFA`, XAF: `F${NBSP}CFA`, EUR: '€', GHS: 'GH₵', NGN: '₦', KES: 'KSh' };

/** Integer cents → "10,00 $ US", "6 500 F CFA", "-3,50 $ US". */
export function money(cents: number | null | undefined, currency = 'USD') {
  if (cents == null || Number.isNaN(cents)) return '—';
  const cur = currency.toUpperCase();
  const digits = ZERO_DECIMAL.has(cur) ? 0 : 2;
  const n = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(cents / 100);
  // fr-FR groups with U+202F, which some fonts render with no width at display sizes: use a regular no-break space.
  return `${n.replace(/\u202f/g, NBSP)}${NBSP}${SUFFIX[cur] ?? cur}`;
}
/** Short money for chart axes: "1,2 k $ US". */
export function moneyCompact(cents: number, currency = 'USD') {
  const cur = currency.toUpperCase();
  const n = new Intl.NumberFormat('fr-FR', { notation: 'compact', maximumFractionDigits: 1 }).format(cents / 100);
  return `${n.replace(/\u202f/g, NBSP)}${NBSP}${SUFFIX[cur] ?? cur}`;
}
export const decimalsFor = (currency: string) => (ZERO_DECIMAL.has(currency.toUpperCase()) ? 0 : 2);
/** "12,50" typed by a person → 1250 cents (XOF: "6500" → 650000). */
export function parseMoney(text: string, currency = 'USD'): number | null {
  const t = text.replace(/[\s  ]/g, '').replace(',', '.');
  if (!(decimalsFor(currency) === 0 ? /^\d+$/ : /^\d+(\.\d{0,2})?$/).test(t)) return null;
  return Math.round(Number(t) * 100);
}

export const num = (n: number | null | undefined) => (n == null ? '—' : new Intl.NumberFormat('fr-FR').format(n).replace(/\u202f/g, NBSP));
export const pct = (r: number | null | undefined, digits = 1) =>
  r == null ? '—' : `${new Intl.NumberFormat('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(r * 100)}${NBSP}%`;

const dtf = new Intl.DateTimeFormat('fr-FR', { timeZone: DISPLAY_TZ, dateStyle: 'short', timeStyle: 'short' });
const df = new Intl.DateTimeFormat('fr-FR', { timeZone: DISPLAY_TZ, dateStyle: 'medium' });
const dshort = new Intl.DateTimeFormat('fr-FR', { timeZone: DISPLAY_TZ, day: 'numeric', month: 'short' });
const valid = (iso?: string | null) => !!iso && !Number.isNaN(Date.parse(iso));

export const fmtDateTime = (iso?: string | null) => (valid(iso) ? dtf.format(new Date(iso!)) : '—');
export const fmtDate = (iso?: string | null) => (valid(iso) ? df.format(new Date(iso!)) : '—');
export const fmtDay = (iso?: string | null) => (valid(iso) ? dshort.format(new Date(iso!)) : '—');
export const utc = (iso?: string | null) => (valid(iso) ? new Date(iso!).toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC') : '');

/** "il y a 3 min" — for "last seen" style columns. */
export function ago(iso?: string | null) {
  if (!valid(iso)) return 'jamais';
  const s = Math.round((Date.now() - Date.parse(iso!)) / 1000);
  const rtf = new Intl.RelativeTimeFormat('fr-FR', { numeric: 'auto' });
  if (Math.abs(s) < 60) return rtf.format(-s, 'second');
  if (Math.abs(s) < 3600) return rtf.format(-Math.round(s / 60), 'minute');
  if (Math.abs(s) < 86400) return rtf.format(-Math.round(s / 3600), 'hour');
  return rtf.format(-Math.round(s / 86400), 'day');
}

export const COUNTRY = (code?: string | null) => {
  if (!code) return '—';
  try { return new Intl.DisplayNames(['fr'], { type: 'region' }).of(code.toUpperCase()) ?? code; } catch { return code; }
};
