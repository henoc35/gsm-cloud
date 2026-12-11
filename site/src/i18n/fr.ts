import { config } from '../config';
import { formatUsd } from './format';

const n = config.productName;
const p = config.pricing;
const base = formatUsd(p.basePrice, 'fr');
const extraPrice = formatUsd(p.extraServerPrice, 'fr');

const fr = {
  locale: 'fr_FR',
  langName: 'Français',

  meta: {
    home: {
      title: `${n} — Panneau d'hébergement mutualisé léger et autonome`,
      description: `${n} transforme vos serveurs en hébergement mutualisé : sites et environnements, PHP, Node, Python, Go, Java, WordPress, sécurité, sauvegardes chiffrées, e-mail et DNS. Léger, rapide, libre.`,
    },
    features: {
      title: `Fonctionnalités — ${n}`,
      description: `Tout ce que fait ${n} : environnements, technologies multi-versions, déploiements Git, WordPress, sécurité, sauvegardes, supervision, e-mail, DNS, revendeurs et marque blanche.`,
    },
    pricing: {
      title: `Tarifs — ${n}`,
      description: `${n} auto-hébergé : gratuit et open source. ${n} Cloud : ${base} par mois pour ${p.includedServers} serveurs, puis ${extraPrice} par serveur supplémentaire. Hébergeurs et registrars : sur devis.`,
    },
    selfHosted: {
      title: `Installer ${n} sur votre serveur — édition auto-hébergée`,
      description: `Installez ${n} gratuitement sur votre propre serveur, avec un seul script. Debian ou Ubuntu, Docker.`,
    },
    security: {
      title: `Sécurité — ${n}`,
      description: `Les principes de sécurité de ${n} : isolation, moindre privilège, actions réversibles, vulnérabilités corrigées en un clic, quarantaine des fichiers malveillants.`,
    },
    providers: {
      title: `${n} pour les hébergeurs et registrars — licence, marque blanche, multi-serveurs`,
      description: `Installez ${n} sur votre propre infrastructure, sous licence et en marque blanche : revendeurs, API de provisionnement, module WHMCS, plusieurs serveurs dans un seul panneau. Sur devis.`,
    },
    legal: {
      title: `Mentions légales — ${n}`,
      description: `Mentions légales du site ${config.domain}.`,
    },
    privacy: {
      title: `Politique de confidentialité — ${n}`,
      description: `Politique de confidentialité du site ${config.domain} et de ${n} Cloud.`,
    },
    notFound: {
      title: `Page introuvable — ${n}`,
      description: `Cette page n'existe pas.`,
    },
  },

  nav: {
    skip: 'Aller au contenu',
    main: 'Navigation principale',
    features: 'Fonctionnalités',
    pricing: 'Tarifs',
    selfHosted: 'Auto-hébergé',
    security: 'Sécurité',
    providers: 'Hébergeurs',
    login: 'Connexion',
    signup: "S'inscrire",
    menu: 'Menu',
    switchTo: 'English',
    switchLabel: 'Read this page in English',
  },

  common: {
    tryCloud: 'Essayer le cloud',
    installFree: 'Installer gratuitement',
    seeFeatures: 'Voir toutes les fonctionnalités',
    seePricing: 'Voir les tarifs',
    toComplete: 'À compléter',
    perMonth: '/ mois',
    taxNote: 'Prix en dollars US (USD), hors taxes. Des taxes peuvent s’appliquer selon votre pays.',
  },

  footer: {
    tagline: `Le panneau d'hébergement mutualisé léger et autonome.`,
    product: 'Produit',
    resources: 'Ressources',
    legal: 'Informations',
    sourceCode: 'Code source',
    contact: 'Contact',
    legalNotice: 'Mentions légales',
    privacy: 'Confidentialité',
    rights: `${n}. Édition auto-hébergée libre et open source.`,
  },

  home: {
    eyebrow: 'Hébergement mutualisé · autonome et léger',
    title: 'Vos serveurs deviennent',
    titleAccent: 'un hébergement complet.',
    lead: `${n} apporte à vos serveurs tout ce qu'un hébergeur attend d'un panneau mutualisé : clients et forfaits, sites et environnements, WordPress, sécurité, sauvegardes, e-mail et DNS. Sans jamais ralentir les sites hébergés.`,
    heroNote: `Auto-hébergé gratuit · Cloud dès ${base} / mois`,
    illustrationTitle: 'Plusieurs serveurs pilotés par un seul panneau',
    illustrationDesc: `Schéma : trois serveurs, chacun avec ses sites, reliés au panneau ${n}.`,
    illustrationPanel: `Panneau ${n}`,
    illustrationServer: 'Serveur',
    illustrationSleeping: 'en veille',

    principleKicker: 'Principe directeur',
    principleTitle: 'La légèreté et la vitesse des sites d’abord.',
    principleText: `Le panneau reste sous 250 Mo de mémoire. Aucune fonctionnalité n'a le droit de ralentir les sites hébergés : les mesures sont faites par le panneau lui-même, sans processus supplémentaire, et un site en veille ne consomme rien.`,
    principleStats: [
      { value: '< 250 Mo', label: 'de mémoire pour le panneau' },
      { value: '0', label: 'ressource utilisée par un site en veille' },
      { value: '6', label: 'familles de technologies, plusieurs versions chacune' },
    ],

    highlightsTitle: 'Ce que vous obtenez',
    highlightsLead: 'Les fonctions d’un panneau mutualisé classique, pensées pour des conteneurs et des déploiements Git.',
    highlights: [
      {
        id: 'sites',
        title: 'Sites et environnements',
        text: 'Production, préproduction… Démarrez, arrêtez, copiez un environnement vers un autre avec retour automatique en cas de problème.',
      },
      {
        id: 'runtimes',
        title: 'Multi-technologies, multi-versions',
        text: 'PHP 8.2 à 8.6, Node, Python, Go, Java et sites statiques. Choisissez la version par site, fin de vie signalée.',
      },
      {
        id: 'deploy',
        title: 'Déploiements Git',
        text: 'Webhooks GitHub, GitLab, Gitea, Forgejo. Journal en direct aux secrets masqués, annulation et retour arrière.',
      },
      {
        id: 'security',
        title: 'Sécurité active',
        text: 'Vulnérabilités WordPress détectées et corrigées en un clic, avec retour arrière. Analyse antimalware et quarantaine restaurable.',
      },
      {
        id: 'backups',
        title: 'Sauvegardes chiffrées',
        text: 'Vers S3, Cloudflare R2, Backblaze B2 et d’autres. Restauration en deux temps : vous gardez, ou vous revenez en arrière.',
      },
      {
        id: 'isolation',
        title: 'Autonome, et compatible avec Coolify',
        text: 'Fonctionne seul sur tout serveur Docker, ou à côté de Coolify sans toucher à ses applications. Plusieurs serveurs dans un seul panneau.',
      },
    ],

    editionsTitle: 'Deux éditions, le même panneau',
    editionsLead: 'Installez-le vous-même gratuitement, ou laissez-nous faire tourner le panneau pendant que vos serveurs restent les vôtres.',
    editionsProviders: 'Hébergeur, registrar ou opérateur de nombreux serveurs ? Installez le panneau sur votre infrastructure, sous licence et à votre marque.',
    editionsProvidersLink: 'Offre hébergeurs',

    ctaTitle: 'Vos sites méritent mieux qu’un panneau lourd.',
    ctaText: 'Commencez avec l’édition Cloud, ou installez la version libre sur votre serveur en quelques minutes.',
  },

  editions: {
    selfHosted: {
      name: 'Auto-hébergé',
      badge: 'Libre et open source',
      price: 'Gratuit',
      priceNote: 'Pour toujours',
      description: `Installez ${n} sur votre propre serveur, avec un seul script.`,
      points: [
        'Toutes les fonctionnalités du panneau',
        'Code source public',
        'Installation par script, mises à jour avec retour arrière',
        'Vos données restent sur votre machine',
      ],
    },
    cloud: {
      name: 'Cloud',
      badge: 'Géré pour vous',
      price: base,
      priceNote: `par mois pour ${p.includedServers} serveurs, puis ${extraPrice} par serveur supplémentaire`,
      description: `Vous apportez vos serveurs, ${n} Cloud les gère depuis app.${config.domain}.`,
      points: [
        `${p.includedServers} serveurs inclus`,
        'Panneau hébergé et mis à jour pour vous',
        'Vos sites tournent sur vos serveurs',
        'Exports disponibles à tout moment',
      ],
    },
    providers: {
      name: 'Hébergeurs',
      badge: 'Hébergeurs et registrars',
      price: 'Sur devis',
      priceNote: 'Licence pour votre infrastructure',
      description: `${n} installé sur vos propres serveurs, à votre marque, pour vendre l’hébergement à vos clients.`,
      points: [
        'Installé sur votre infrastructure, sous licence',
        'Marque blanche, revendeurs et sous-comptes',
        'API de provisionnement et module WHMCS',
        'Support prioritaire',
      ],
      cta: 'Découvrir l’offre',
    },
  },

  features: {
    title: 'Fonctionnalités',
    lead: `Tout ce qu'il faut pour héberger des dizaines de sites sur vos serveurs, sans alourdir vos machines.`,
    groups: [
      {
        id: 'sites',
        title: 'Sites et environnements',
        intro: 'Chaque site se décline en environnements indépendants.',
        items: [
          'Environnements de production, préproduction et autres',
          'Démarrage, arrêt et redémarrage ; un environnement arrêté ne consomme rien',
          'Mise en veille automatique selon le forfait',
          'Copie d’un environnement vers un autre (fichiers et/ou base), adresses WordPress réécrites, retour automatique si le site ne répond plus',
          'Domaines par environnement, HTTPS forcé, HSTS, redirections, accès limité par IP ou par mot de passe',
          'Préproduction protégée : non indexée, e-mails capturés',
        ],
      },
      {
        id: 'runtimes',
        title: 'Technologies et versions',
        intro: 'Des modèles déclaratifs par technologie, plusieurs versions maintenues.',
        items: [
          'PHP 8.2 à 8.6 sur OpenLiteSpeed, Nginx + PHP-FPM ou Apache',
          'Node 22, 24 et 26 LTS',
          'Python 3.11 à 3.13 (Django, Flask, FastAPI)',
          'Go 1.23 à 1.25',
          'Java 17, 21 et 25 LTS (Spring Boot ou jar)',
          'Sites statiques',
          'Cycle N, N-1, N-2 et fin de vie signalée',
        ],
      },
      {
        id: 'deploy',
        title: 'Déploiements Git',
        intro: 'Poussez votre code, le panneau s’occupe du reste.',
        items: [
          'Webhooks GitHub, GitLab, Gitea et Forgejo',
          'File d’attente par environnement, étapes et journal en direct',
          'Secrets masqués dans les journaux',
          'Annulation et retour arrière',
          'Variables d’environnement jamais réaffichées',
        ],
      },
      {
        id: 'wordpress',
        title: 'Boîte à outils WordPress',
        intro: 'Pour les agences qui gèrent beaucoup de sites WordPress.',
        items: [
          'Installation de WordPress en un clic',
          'Mises à jour avec sauvegarde et retour automatique',
          'Politique de mise à jour de nuit, mode maintenance',
          'Vue d’ensemble et mise à jour de toute la flotte',
          'Import d’une sauvegarde cPanel ou d’une archive de site',
        ],
      },
      {
        id: 'security',
        title: 'Sécurité',
        intro: 'Détecter, corriger, et pouvoir revenir en arrière.',
        items: [
          'Correspondance des extensions et thèmes WordPress avec une base de vulnérabilités, priorités P0 à P3',
          'Correction en un clic ou partout à la fois : sauvegarde, mise à jour, contrôle, retour arrière en cas d’échec',
          'Analyse antimalware nocturne et quarantaine restaurable 30 jours, sans suppression',
          'Adresses IP malveillantes bloquées (CrowdSec)',
          'Pare-feu applicatif (WAF) : en cours de développement',
        ],
      },
      {
        id: 'backups',
        title: 'Sauvegardes',
        intro: 'Chiffrées, dédupliquées, et restaurables sans risque.',
        items: [
          'Vers le disque du serveur ou un stockage compatible S3 : Amazon S3, Cloudflare R2, Backblaze B2, Wasabi, MinIO',
          'De 1 à 24 sauvegardes par jour selon le forfait',
          'Restauration en deux temps : l’état actuel est sauvegardé, puis vous gardez ou revenez en arrière pendant 7 jours',
          'Kit de reprise à conserver hors du serveur',
        ],
      },
      {
        id: 'monitoring',
        title: 'Supervision et disponibilité',
        intro: 'Savoir avant vos clients.',
        items: [
          'Vérification de chaque site toutes les 5 minutes, alertes et retour à la normale',
          'Disponibilité sur 24 h et 7 jours, temps de réponse',
          'Processeur, mémoire et disque par environnement face aux limites du forfait',
          'Surveillance du serveur et diagnostic HTTPS (certificats, HTTP/2, HSTS)',
          'Journaux d’accès, d’erreurs et de l’application',
        ],
      },
      {
        id: 'mail',
        title: 'E-mail',
        intro: 'Boîtes mail hébergées et envoi fiable depuis les sites.',
        items: [
          'Boîtes mail, alias, listes de diffusion, adresse attrape-tout',
          'Clé DKIM générée, enregistrements MX, SPF, DMARC vérifiés',
          'Identifiants SMTP par environnement, quotas d’envoi par forfait',
          'Blocage automatique en cas de pic d’envoi',
        ],
      },
      {
        id: 'dns',
        title: 'DNS',
        intro: 'Avec ou sans Cloudflare.',
        items: [
          'Connexion Cloudflare avec le compte de chaque client',
          'Zones et enregistrements, « pointer ce site vers le serveur »',
          'Ou DNS faisant autorité sur votre propre serveur',
        ],
      },
      {
        id: 'resellers',
        title: 'Revendeurs et marque blanche',
        intro: 'Revendez l’hébergement sous votre marque.',
        items: [
          'Clients, forfaits et quotas modifiables depuis l’interface',
          'Revendeurs avec leurs propres clients et forfaits',
          'Marque par revendeur : nom, logo, couleur, contact du support, adresse du panneau',
          'Appliquée à l’interface, à la page de connexion et aux e-mails',
        ],
      },
      {
        id: 'access',
        title: 'Accès et comptes',
        intro: 'Une connexion simple et solide.',
        items: [
          'Clés d’accès (passkeys) et connexion par code envoyé par e-mail',
          'Double authentification obligatoire pour l’équipe',
          'Droits par site pour chaque utilisateur',
          'Comptes SFTP/SSH, terminal web et gestionnaire de fichiers',
        ],
      },
      {
        id: 'platform',
        title: 'Plateforme',
        intro: 'Plusieurs serveurs, une seule interface, et de quoi automatiser.',
        items: [
          'Plusieurs serveurs dans un seul panneau',
          'Isolation stricte de chaque site',
          'Serveur MCP pour piloter le panneau depuis des agents IA',
          'Jetons d’API et webhooks signés',
          'Exports de l’historique',
          'Modules externes dans n’importe quel langage',
        ],
      },
    ],
  },

  pricing: {
    title: 'Tarifs',
    lead: 'Un prix lisible, qui dépend uniquement du nombre de serveurs connectés.',
    calcTitle: 'Estimez votre prix Cloud',
    calcLabel: 'Nombre de serveurs',
    calcResult: 'par mois',
    calcIncluded: `${base} pour les ${p.includedServers} premiers serveurs`,
    calcExtraNone: '· aucun serveur supplémentaire',
    calcExtraSome: `+ {n} × ${extraPrice}`,
    faqTitle: 'Questions fréquentes',
    faq: [
      {
        q: 'Qu’est-ce qu’un « serveur » ?',
        a: `Une machine Linux (un serveur dédié ou un VPS) que vous louez chez l’hébergeur de votre choix et que vous connectez à ${n}. Vos sites tournent sur cette machine ; ${n} Cloud la gère depuis le panneau.`,
      },
      {
        q: 'Quelle différence entre l’auto-hébergé et le Cloud ?',
        a: `C’est le même panneau. En auto-hébergé, vous l’installez et le maintenez sur votre serveur, gratuitement. Avec le Cloud, nous faisons tourner et mettons à jour le panneau ; vous n’apportez que les serveurs où vivent vos sites.`,
      },
      {
        q: 'Puis-je partir à tout moment ?',
        a: `Oui. Vos sites restent sur vos serveurs, et des exports existent : bases de données, historique, sauvegardes dans votre propre stockage. Vous pouvez aussi passer à l’édition auto-hébergée, qui est le même logiciel.`,
      },
      {
        q: 'Mes données sont-elles portables ?',
        a: `Oui. Les sauvegardes peuvent aller vers votre propre stockage compatible S3, les bases s’exportent en .sql.gz et l’historique s’exporte depuis le panneau. Le code de l’édition auto-hébergée est public.`,
      },
      {
        q: 'Les prix incluent-ils les taxes ?',
        a: 'Non. Les prix sont indiqués en dollars US, hors taxes. Des taxes peuvent s’appliquer selon votre pays.',
      },
    ],
  },

  selfHosted: {
    title: 'Auto-hébergé, libre et gratuit',
    lead: `Installez ${n} sur votre propre serveur, avec un seul script. Le panneau reste sous 250 Mo de mémoire.`,
    commandLabel: 'Commande d’installation',
    updateHint: 'Pour mettre à jour, relancez la même commande : sauvegarde avant la mise à jour, retour automatique en cas d’échec.',
    uninstallHint: 'Pour désinstaller en gardant vos données :',
    copy: 'Copier',
    copied: 'Copié',
    requirementsTitle: 'Prérequis',
    requirements: [
      { title: 'Debian ou Ubuntu', text: 'Cible principale, testée. La famille Red Hat est prise en charge, moins éprouvée.' },
      { title: 'Docker', text: 'L’installeur peut l’installer pour vous.' },
      { title: 'Coolify (facultatif)', text: `${n} n'a pas besoin de Coolify. S'il est déjà installé, ${n} s'installe à côté sans toucher à ses applications.` },
    ],
    stepsTitle: 'En trois étapes',
    steps: [
      { title: 'Lancez le script', text: 'Une commande, sur un serveur Debian ou Ubuntu.' },
      { title: 'Ouvrez le panneau', text: 'Avec l’adresse e-mail administrateur donnée à l’installation, puis ajoutez une clé d’accès.' },
      { title: 'Ajoutez vos sites', text: 'Choisissez la technologie et la version, connectez votre dépôt Git ou installez WordPress.' },
    ],
    repoTitle: 'Le code est public',
    repoText: 'Consultez le code source, signalez un problème ou proposez une amélioration sur le dépôt.',
    repoCta: 'Voir le dépôt',
    preferCloud: 'Vous préférez ne pas maintenir le panneau ?',
  },

  security: {
    title: 'Sécurité',
    lead: `Les principes qui guident ${n}. Chaque action risquée est précédée d’une sauvegarde et peut être annulée.`,
    principles: [
      {
        id: 'isolation',
        title: 'Isolation',
        text: 'Chaque environnement tourne dans ses propres conteneurs. Les autres applications du serveur, Coolify compris, ne sont jamais touchées.',
      },
      {
        id: 'reversible',
        title: 'Tout est réversible',
        text: 'Mises à jour, corrections, imports et restaurations sont précédés d’une sauvegarde, avec retour arrière automatique en cas d’échec.',
      },
      {
        id: 'privilege',
        title: 'Moindre privilège',
        text: 'Droits par site, jetons d’API en lecture seule par défaut et jamais plus puissants que leur propriétaire.',
      },
      {
        id: 'secrets',
        title: 'Secrets protégés',
        text: 'Les valeurs sensibles ne sont jamais réaffichées et sont masquées dans les journaux. Les sauvegardes sont chiffrées.',
      },
      {
        id: 'auth',
        title: 'Authentification forte',
        text: 'Clés d’accès (passkeys), code à usage unique limité en essais, double authentification obligatoire pour l’équipe.',
      },
      {
        id: 'detect',
        title: 'Détection et correction',
        text: 'Vulnérabilités WordPress classées par priorité, corrigées en un clic. Analyse antimalware et quarantaine restaurable plutôt que suppression.',
      },
      {
        id: 'audit',
        title: 'Traçabilité',
        text: 'Les actions sensibles, dont la connexion « en tant que » un client, sont journalisées. L’historique s’exporte.',
      },
      {
        id: 'light',
        title: 'Sans alourdir les sites',
        text: 'La sécurité ne doit pas coûter la performance : aucune fonctionnalité n’a le droit de ralentir les sites hébergés.',
      },
    ],
    reportTitle: 'Signaler une vulnérabilité',
    reportText: 'Vous avez trouvé une faille ? Écrivez-nous avant toute divulgation publique :',
  },

  providers: {
    kicker: 'Hébergeurs · registrars · opérateurs multi-serveurs',
    title: `${n} sur votre infrastructure, à votre marque.`,
    lead: `Pour les hébergeurs, les registrars et les opérateurs de nombreux serveurs : installez ${n} sur vos propres machines sous licence, vendez l’hébergement sous votre nom et pilotez tout votre parc depuis un seul panneau.`,
    ctaContact: 'Nous contacter',
    ctaFeatures: 'Voir les fonctionnalités',
    statusAvailable: 'Disponible',
    statusComing: 'En préparation',

    includedTitle: 'Ce que comprend l’offre',
    includedLead: 'Le même panneau que les autres éditions, avec ce qu’il faut pour l’exploiter à grande échelle.',
    included: [
      {
        id: 'license',
        title: 'Sur votre infrastructure, sous licence',
        text: `${n} tourne sur vos serveurs, dans vos centres de données. Vos données et celles de vos clients ne passent pas par nous. Conditions de licence sur devis, selon votre parc.`,
      },
      {
        id: 'whitelabel',
        title: 'Marque blanche',
        text: 'Votre nom, votre logo, votre couleur, le contact de votre support et l’adresse de votre panneau, sur l’interface, la page de connexion et les e-mails.',
      },
      {
        id: 'resellers',
        title: 'Revendeurs et sous-comptes',
        text: 'Vos revendeurs ont leurs propres clients, forfaits, quotas et leur propre marque. Droits par site pour chaque utilisateur d’un compte.',
      },
      {
        id: 'provisioning',
        title: 'API de provisionnement et module WHMCS',
        text: 'Commande payée, compte créé ; impayé, compte suspendu ; résiliation, changement d’offre, relevé d’usage et connexion directe au panneau. Module serveur WHMCS fourni ; la même API sert à d’autres logiciels de facturation.',
      },
      {
        id: 'servers',
        title: 'Plusieurs serveurs, un seul panneau',
        text: 'Tous vos serveurs dans la même interface, avec leur charge, leur mémoire, leur disque et leurs mises à jour système.',
      },
      {
        id: 'isolated',
        title: 'Mode isolé : un conteneur par site',
        text: 'Chaque environnement de chaque site tourne dans ses propres conteneurs, avec les limites de son forfait. Un site arrêté ou en veille ne consomme rien.',
      },
      {
        id: 'updates',
        title: 'Mises à jour réversibles',
        text: 'Chaque mise à jour du panneau est précédée d’une sauvegarde, avec retour automatique si la nouvelle version ne démarre pas.',
      },
      {
        id: 'support',
        title: 'Support prioritaire',
        text: 'Un contact direct avec l’équipe qui développe le panneau, pour l’installation, la mise en production et la suite.',
      },
    ],

    comingTitle: 'En préparation',
    comingLead: 'Ces fonctions ne sont pas encore disponibles. Si l’une d’elles est déterminante pour vous, dites-le-nous dans le formulaire : vos besoins orientent l’ordre de développement.',
    coming: [
      {
        id: 'density',
        title: 'Mode mutualisé haute densité',
        text: 'Beaucoup plus de petits sites par serveur, en partageant les processus entre comptes, à côté du mode isolé.',
      },
      {
        id: 'storage',
        title: 'Stockage répliqué et distribué',
        text: 'Les fichiers et les bases des sites répliqués entre plusieurs serveurs, pour ne plus dépendre d’un seul disque.',
      },
      {
        id: 'regions',
        title: 'Multi-région',
        text: 'Des serveurs répartis dans plusieurs régions, pilotés depuis le même panneau, avec le choix de la région par client ou par site.',
      },
      {
        id: 'signed',
        title: 'Mises à jour signées sur tout le parc',
        text: 'Des versions signées, vérifiées avant installation, que vous déployez vous-même sur tous vos serveurs, au rythme que vous choisissez.',
      },
    ],

    stepsTitle: 'Comment ça se passe',
    steps: [
      { title: 'Vous nous écrivez', text: 'Votre parc, vos volumes, vos outils de facturation et ce que vous attendez du panneau.' },
      { title: 'Nous étudions votre cas', text: 'Ce qui est disponible aujourd’hui, ce qui manque, et un essai sur vos serveurs si c’est utile.' },
      { title: 'Proposition de licence', text: 'Un devis adapté à votre infrastructure et au support dont vous avez besoin.' },
    ],

    form: {
      title: 'Parlons de votre infrastructure',
      lead: 'Quelques informations pour préparer notre réponse. Les champs marqués d’un astérisque sont obligatoires.',
      required: 'obligatoire',
      optional: 'facultatif',
      company: 'Société',
      name: 'Nom et prénom',
      email: 'Adresse e-mail professionnelle',
      country: 'Pays',
      servers: 'Nombre de serveurs',
      sites: 'Nombre de sites hébergés',
      choose: 'Choisir…',
      serverRanges: ['1 à 10', '11 à 50', '51 à 200', '201 à 1 000', 'Plus de 1 000'],
      siteRanges: ['Moins de 1 000', '1 000 à 10 000', '10 000 à 100 000', 'Plus de 100 000', 'Je ne sais pas encore'],
      message: 'Votre projet',
      messageHint: 'Par exemple : outils de facturation, technologies hébergées, régions, délais.',
      honeypot: 'Ne remplissez pas ce champ',
      consentBefore: `J’accepte que ${n} utilise ces informations pour répondre à ma demande. Voir la `,
      consentLink: 'politique de confidentialité',
      consentAfter: '.',
      submit: 'Envoyer la demande',
      submitMail: 'Préparer l’e-mail',
      sending: 'Envoi en cours…',
      mailNote: 'L’envoi ouvre votre logiciel de messagerie avec un message prérempli, à envoyer à',
      directNote: 'Vous pouvez aussi écrire directement à',
      errors: {
        required: 'Ce champ est obligatoire.',
        email: 'Saisissez une adresse e-mail valide, par exemple nom@societe.com.',
        consent: 'Cochez cette case pour que nous puissions vous répondre.',
        summary: 'Le formulaire contient des erreurs. Corrigez les champs signalés.',
      },
      success: 'Merci, votre demande est envoyée. Nous vous répondrons par e-mail.',
      mailOpened: 'Votre logiciel de messagerie devrait s’ouvrir avec le message prérempli. S’il ne s’ouvre pas, écrivez-nous à',
      failure: 'L’envoi n’a pas abouti. Réessayez, ou écrivez-nous à',
      mailSubject: `Offre hébergeurs ${n}`,
    },
  },

  legal: {
    title: 'Mentions légales',
    notice: 'Page à compléter. Le texte définitif des mentions légales doit être rédigé et validé par l’éditeur du site avant la mise en ligne.',
    sections: ['Éditeur du site', 'Directeur de la publication', 'Hébergeur', 'Propriété intellectuelle', 'Contact'],
  },
  privacy: {
    title: 'Politique de confidentialité',
    notice: 'Page à compléter. La politique de confidentialité définitive doit être rédigée et validée par l’éditeur avant la mise en ligne.',
    sections: [
      'Responsable du traitement',
      'Données collectées',
      'Finalités et bases légales',
      'Durées de conservation',
      'Sous-traitants et transferts',
      'Vos droits',
      'Cookies',
      'Formulaire de contact (offre hébergeurs)',
    ],
    siteNote: 'Ce site vitrine ne dépose aucun cookie et ne charge aucun script tiers.',
  },

  notFound: {
    code: '404',
    title: 'Cette page n’existe pas.',
    text: 'Le lien est peut-être ancien, ou l’adresse contient une faute de frappe.',
    back: 'Retour à l’accueil',
  },
};

export type Dict = typeof fr;
export default fr;
