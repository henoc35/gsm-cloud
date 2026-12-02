/**
 * Configuration centrale du site vitrine.
 * Le nom du produit et le domaine ne sont pas encore arrêtés :
 * c'est le SEUL endroit à modifier (le build régénère pages, sitemap, robots et balises Open Graph).
 */
export const config = {
  /** Nom affiché partout (en-tête, titres, textes). */
  productName: 'Navirack',
  /** Domaine du site vitrine, sans protocole. */
  domain: 'example.io',
  /** Adresse du panneau Navirack Cloud (connexion / inscription). */
  appUrl: 'https://app.example.io',
  /** Dépôt de l'édition auto-hébergée (libre et open source). */
  repoUrl: 'https://github.com/henoc35/gsm-server',
  /** Adresse de contact (À REMPLACER). Utilisée aussi par le formulaire « Hébergeurs » si contactEndpoint est vide. */
  contactEmail: 'contact@example.io',
  /**
   * Adresse (URL) qui reçoit en POST le formulaire de la page « Hébergeurs ».
   * Vide : le formulaire ouvre le logiciel de messagerie du visiteur (lien mailto: vers contactEmail).
   * Renseignée : envoi en application/x-www-form-urlencoded ; le serveur doit autoriser l'origine du site (CORS)
   * et ignorer les envois dont le champ piège « website » est rempli.
   */
  contactEndpoint: '' as string,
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
