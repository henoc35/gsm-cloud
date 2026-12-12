/**
 * Central configuration of the marketing site.
 * The product name and domain are not final yet:
 * this is the ONLY place to change (the build regenerates pages, sitemap, robots and Open Graph tags).
 * The Docker build can override the domain and the panel address with SITE_DOMAIN and SITE_APP_URL.
 */
const domain: string = import.meta.env.VITE_SITE_DOMAIN || 'example.io';

export const config = {
  /** Name shown everywhere (header, titles, texts). */
  productName: 'Navirack',
  /** Domain of the marketing site, without protocol. */
  domain,
  /** Address of the Navirack Cloud panel (sign in / sign up). */
  appUrl: import.meta.env.VITE_SITE_APP_URL || `https://app.${domain}`,
  /** Repository of the self-hosted edition (free and open source). */
  repoUrl: 'https://github.com/henoc35/gsm-server',
  /** Contact address (TO REPLACE). Also used by the hosting providers form when contactEndpoint is empty. */
  contactEmail: import.meta.env.VITE_SITE_CONTACT_EMAIL || `contact@${domain}`,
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
export const installCommand = `curl -fsSL https://${config.domain}/install.sh | sudo bash`;
export const uninstallCommand = `curl -fsSL https://${config.domain}/uninstall.sh | sudo bash`;

/** Monthly price of the Cloud edition for n servers (n >= 1). */
export function cloudMonthlyPrice(servers: number): number {
  const { basePrice, includedServers, extraServerPrice } = config.pricing;
  const extra = Math.max(0, servers - includedServers);
  return Math.round((basePrice + extra * extraServerPrice) * 100) / 100;
}
