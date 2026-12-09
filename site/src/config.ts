/**
 * Central configuration of the marketing site.
 * The product name and domain are not final yet:
 * this is the ONLY place to change (the build regenerates pages, sitemap, robots and Open Graph tags).
 */
export const config = {
  /** Name shown everywhere (header, titles, texts). */
  productName: 'Navirack',
  /** Domain of the marketing site, without protocol. */
  domain: 'example.io',
  /** Address of the Navirack Cloud panel (sign in / sign up). */
  appUrl: 'https://app.example.io',
  /** Repository of the self-hosted edition (free and open source). */
  repoUrl: 'https://github.com/henoc35/gsm-server',
  /** Contact address (TO REPLACE). Also used by the hosting providers form when contactEndpoint is empty. */
  contactEmail: 'contact@example.io',
  /**
   * URL that receives the hosting providers form by POST.
   * Empty: the form opens the visitor's mail client (mailto: link to contactEmail).
   * Set: sent as application/x-www-form-urlencoded; the server must allow the site's origin (CORS)
   * and ignore submissions whose "website" honeypot field is filled.
   */
  contactEndpoint: '' as string,
  /** Cloud edition prices, in US dollars, excluding taxes. */
  pricing: {
    currency: 'USD',
    basePrice: 10,
    includedServers: 3,
    extraServerPrice: 1.99,
  },
} as const;

export const siteUrl = `https://${config.domain}`;
export const signupUrl = `${config.appUrl}/signup`;
export const loginUrl = `${config.appUrl}/login`;
export const installCommand = `curl -fsSL https://${config.domain}/install.sh | sudo sh`;

/** Monthly price of the Cloud edition for n servers (n >= 1). */
export function cloudMonthlyPrice(servers: number): number {
  const { basePrice, includedServers, extraServerPrice } = config.pricing;
  const extra = Math.max(0, servers - includedServers);
  return Math.round((basePrice + extra * extraServerPrice) * 100) / 100;
}
