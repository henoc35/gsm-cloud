/**
 * Configuration centrale du site vitrine.
 * Le nom du produit et le domaine ne sont pas encore arrêtés :
 * c'est le SEUL endroit à modifier (le build régénère pages, sitemap, robots et balises Open Graph).
 */
export const config = {
  /** Nom affiché partout (en-tête, titres, textes). */
  productName: 'GSM',
  /** Domaine du site vitrine, sans protocole. */
  domain: 'example.io',
  /** Adresse du panneau GSM Cloud (connexion / inscription). */
  appUrl: 'https://app.example.io',
  /** Dépôt de l'édition auto-hébergée (libre et open source). */
  repoUrl: 'https://github.com/henoc35/gsm-server',
  /** Adresse de contact (À REMPLACER). */
  contactEmail: 'contact@example.io',
  /** Tarifs de l'édition Cloud, en dollars US, hors taxes. */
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

/** Prix mensuel de l'édition Cloud pour n serveurs (n >= 1). */
export function cloudMonthlyPrice(servers: number): number {
  const { basePrice, includedServers, extraServerPrice } = config.pricing;
  const extra = Math.max(0, servers - includedServers);
  return Math.round((basePrice + extra * extraServerPrice) * 100) / 100;
}
