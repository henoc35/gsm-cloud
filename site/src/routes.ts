export type Lang = 'fr' | 'en';
export const langs: Lang[] = ['fr', 'en'];

export type PageId =
  | 'home'
  | 'features'
  | 'pricing'
  | 'selfHosted'
  | 'security'
  | 'providers'
  | 'legal'
  | 'privacy'
  | 'notFound';

/** Chemins publics de chaque page, par langue (toujours avec la barre finale). */
export const paths: Record<Exclude<PageId, 'notFound'>, Record<Lang, string>> = {
  home: { fr: '/', en: '/en/' },
  features: { fr: '/fonctionnalites/', en: '/en/features/' },
  pricing: { fr: '/tarifs/', en: '/en/pricing/' },
  selfHosted: { fr: '/auto-heberge/', en: '/en/self-hosted/' },
  security: { fr: '/securite/', en: '/en/security/' },
  providers: { fr: '/hebergeurs/', en: '/en/hosting-providers/' },
  legal: { fr: '/mentions-legales/', en: '/en/legal-notice/' },
  privacy: { fr: '/confidentialite/', en: '/en/privacy/' },
};

export function pathFor(page: PageId, lang: Lang): string {
  if (page === 'notFound') return paths.home[lang];
  return paths[page][lang];
}

/** Pages listées dans le sitemap (les pages légales y figurent une fois complétées). */
export const indexedPages: Exclude<PageId, 'notFound'>[] = [
  'home',
  'features',
  'pricing',
  'selfHosted',
  'security',
  'providers',
  'legal',
  'privacy',
];
