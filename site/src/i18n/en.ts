import { config } from '../config';
import type { Dict } from './fr';

const n = config.productName;
const p = config.pricing;

const en: Dict = {
  locale: 'en_US',
  langName: 'English',

  meta: {
    home: {
      title: `${n} — Shared hosting on top of Coolify`,
      description: `${n} turns your Coolify servers into shared hosting: sites and environments, PHP, Node, Python, Go, Java, WordPress, security, encrypted backups, e-mail and DNS. Light, fast, open source.`,
    },
    features: {
      title: `Features — ${n}`,
      description: `Everything ${n} does: environments, multi-version runtimes, Git deployments, WordPress, security, backups, monitoring, e-mail, DNS, resellers and white label.`,
    },
    pricing: {
      title: `Pricing — ${n}`,
      description: `${n} self-hosted: free and open source. ${n} Cloud: $${p.basePrice}/month for ${p.includedServers} servers, then $${p.extraServerPrice}/month per extra server.`,
    },
    selfHosted: {
      title: `Install ${n} on your server — self-hosted edition`,
      description: `Install ${n} for free on your own server, next to Coolify, with a single script. Debian or Ubuntu, Docker.`,
    },
    security: {
      title: `Security — ${n}`,
      description: `${n}'s security principles: isolation, least privilege, reversible actions, one-click vulnerability fixes, malware quarantine.`,
    },
    legal: {
      title: `Legal notice — ${n}`,
      description: `Legal notice for ${config.domain}.`,
    },
    privacy: {
      title: `Privacy policy — ${n}`,
      description: `Privacy policy for ${config.domain} and ${n} Cloud.`,
    },
    notFound: {
      title: `Page not found — ${n}`,
      description: `This page does not exist.`,
    },
  },

  nav: {
    skip: 'Skip to content',
    main: 'Main navigation',
    features: 'Features',
    pricing: 'Pricing',
    selfHosted: 'Self-hosted',
    security: 'Security',
    login: 'Log in',
    signup: 'Sign up',
    menu: 'Menu',
    switchTo: 'Français',
    switchLabel: 'Lire cette page en français',
  },

  common: {
    tryCloud: 'Try the cloud',
    installFree: 'Install for free',
    seeFeatures: 'See all features',
    seePricing: 'See pricing',
    toComplete: 'To be completed',
    perMonth: '/ month',
    taxNote: 'Prices in US dollars (USD), excluding taxes. Taxes may apply depending on your country.',
  },

  footer: {
    tagline: 'The lightweight shared-hosting control panel, on top of Coolify.',
    product: 'Product',
    resources: 'Resources',
    legal: 'Information',
    sourceCode: 'Source code',
    contact: 'Contact',
    legalNotice: 'Legal notice',
    privacy: 'Privacy',
    rights: `${n}. Self-hosted edition free and open source.`,
  },

  home: {
    eyebrow: 'Shared hosting · on top of Coolify',
    title: 'Your servers become',
    titleAccent: 'a complete hosting platform.',
    lead: `${n} adds to Coolify everything a host expects from a shared-hosting panel: customers and plans, sites and environments, WordPress, security, backups, e-mail and DNS. Without ever slowing down hosted sites.`,
    heroNote: `Self-hosted free · Cloud from $${p.basePrice} / month`,
    illustrationTitle: 'Several servers managed from one panel',
    illustrationDesc: `Diagram: three servers, each running its sites, connected to the ${n} panel.`,
    illustrationPanel: `${n} panel`,
    illustrationServer: 'Server',
    illustrationSleeping: 'sleeping',

    principleKicker: 'Guiding principle',
    principleTitle: 'Lightness and site performance first.',
    principleText: `The panel stays under 250 MB of RAM. No feature is allowed to slow down hosted sites: metrics are collected by the panel itself, with no extra process, and a sleeping site uses no resources.`,
    principleStats: [
      { value: '< 250 MB', label: 'of RAM for the panel' },
      { value: '0', label: 'resources used by a sleeping site' },
      { value: '6', label: 'runtime families, several versions each' },
    ],

    highlightsTitle: 'What you get',
    highlightsLead: 'The features of a classic shared-hosting panel, designed for containers and Git deployments.',
    highlights: [
      {
        id: 'sites',
        title: 'Sites and environments',
        text: 'Production, staging… Start, stop, copy one environment to another with automatic rollback if something goes wrong.',
      },
      {
        id: 'runtimes',
        title: 'Multiple runtimes and versions',
        text: 'PHP 8.2 to 8.6, Node, Python, Go, Java and static sites. Pick the version per site, end of life flagged.',
      },
      {
        id: 'deploy',
        title: 'Git deployments',
        text: 'GitHub, GitLab, Gitea, Forgejo webhooks. Live logs with masked secrets, cancel and rollback.',
      },
      {
        id: 'security',
        title: 'Active security',
        text: 'WordPress vulnerabilities detected and fixed in one click, with rollback. Malware scanning and restorable quarantine.',
      },
      {
        id: 'backups',
        title: 'Encrypted backups',
        text: 'To S3, Cloudflare R2, Backblaze B2 and more. Two-step restore: keep the result, or go back.',
      },
      {
        id: 'isolation',
        title: 'Next to Coolify, never in its way',
        text: 'Strict isolation from existing Coolify apps. Several servers in a single panel.',
      },
    ],

    editionsTitle: 'Two editions, the same panel',
    editionsLead: 'Install it yourself for free, or let us run the panel while your servers stay yours.',

    ctaTitle: 'Your sites deserve better than a heavy panel.',
    ctaText: 'Start with the Cloud edition, or install the open-source version on your server in minutes.',
  },

  editions: {
    selfHosted: {
      name: 'Self-hosted',
      badge: 'Free and open source',
      price: 'Free',
      priceNote: 'Forever',
      description: `Install ${n} on your own server, next to Coolify, with a single script.`,
      points: [
        'Every panel feature',
        'Public source code',
        'Script install, updates with rollback',
        'Your data stays on your machine',
      ],
    },
    cloud: {
      name: 'Cloud',
      badge: 'Managed for you',
      price: `$${p.basePrice}`,
      priceNote: `per month for ${p.includedServers} servers, then $${p.extraServerPrice} per extra server`,
      description: `You bring your servers, ${n} Cloud manages them from app.${config.domain}.`,
      points: [
        `${p.includedServers} servers included`,
        'Panel hosted and updated for you',
        'Your sites run on your servers',
        'Exports available at any time',
      ],
    },
  },

  features: {
    title: 'Features',
    lead: 'Everything you need to host dozens of sites on your servers, without leaving Coolify and without weighing your machines down.',
    groups: [
      {
        id: 'sites',
        title: 'Sites and environments',
        intro: 'Every site comes with independent environments.',
        items: [
          'Production, staging and other environments',
          'Start, stop and restart; a stopped environment uses nothing',
          'Automatic sleep according to the plan',
          'Copy one environment to another (files and/or database), WordPress URLs rewritten, automatic rollback if the site stops responding',
          'Domains per environment, forced HTTPS, HSTS, redirects, access restricted by IP or password',
          'Protected staging: not indexed, e-mails captured',
        ],
      },
      {
        id: 'runtimes',
        title: 'Runtimes and versions',
        intro: 'Declarative templates per runtime, several maintained versions.',
        items: [
          'PHP 8.2 to 8.6 on OpenLiteSpeed, Nginx + PHP-FPM or Apache',
          'Node 22, 24 and 26 LTS',
          'Python 3.11 to 3.13 (Django, Flask, FastAPI)',
          'Go 1.23 to 1.25',
          'Java 17, 21 and 25 LTS (Spring Boot or jar)',
          'Static sites',
          'N, N-1, N-2 cycle and end of life flagged',
        ],
      },
      {
        id: 'deploy',
        title: 'Git deployments',
        intro: 'Push your code, the panel does the rest.',
        items: [
          'GitHub, GitLab, Gitea and Forgejo webhooks',
          'Per-environment queue, steps and live log',
          'Secrets masked in logs',
          'Cancel and rollback',
          'Environment variables never displayed again',
        ],
      },
      {
        id: 'wordpress',
        title: 'WordPress toolkit',
        intro: 'For agencies running many WordPress sites.',
        items: [
          'One-click WordPress install',
          'Updates with backup and automatic rollback',
          'Nightly update policy, maintenance mode',
          'Fleet overview and fleet-wide updates',
          'Import from a cPanel backup or a site archive',
        ],
      },
      {
        id: 'security',
        title: 'Security',
        intro: 'Detect, fix, and always be able to go back.',
        items: [
          'WordPress plugins and themes matched against a vulnerability database, P0 to P3 priorities',
          'One-click fix, or everywhere at once: backup, update, check, rollback on failure',
          'Nightly malware scan and 30-day restorable quarantine, nothing deleted',
          'Malicious IP addresses blocked (CrowdSec)',
          'Web application firewall (WAF): in progress',
        ],
      },
      {
        id: 'backups',
        title: 'Backups',
        intro: 'Encrypted, deduplicated, and safe to restore.',
        items: [
          'To the server disk or any S3-compatible storage: Amazon S3, Cloudflare R2, Backblaze B2, Wasabi, MinIO',
          'From 1 to 24 backups a day depending on the plan',
          'Two-step restore: the current state is saved, then keep it or go back for 7 days',
          'Recovery kit to keep off the server',
        ],
      },
      {
        id: 'monitoring',
        title: 'Monitoring and uptime',
        intro: 'Know before your customers do.',
        items: [
          'Every site checked every 5 minutes, alerts on failure and recovery',
          '24-hour and 7-day uptime, response time',
          'CPU, memory and disk per environment against plan limits',
          'Server monitoring and HTTPS diagnostics (certificates, HTTP/2, HSTS)',
          'Access, error and application logs',
        ],
      },
      {
        id: 'mail',
        title: 'E-mail',
        intro: 'Hosted mailboxes and reliable sending from sites.',
        items: [
          'Mailboxes, aliases, mailing lists, catch-all address',
          'DKIM key generated, MX, SPF, DMARC records checked',
          'SMTP credentials per environment, sending quotas per plan',
          'Automatic block on sending spikes',
        ],
      },
      {
        id: 'dns',
        title: 'DNS',
        intro: 'With or without Cloudflare.',
        items: [
          'Cloudflare connection with each customer’s own account',
          'Zones and records, “point this site to the server”',
          'Or authoritative DNS on your own server',
        ],
      },
      {
        id: 'resellers',
        title: 'Resellers and white label',
        intro: 'Resell hosting under your own brand.',
        items: [
          'Customers, plans and quotas editable from the interface',
          'Resellers with their own customers and plans',
          'Branding per reseller: name, logo, colour, support contact, panel hostname',
          'Applied to the interface, the sign-in page and e-mails',
        ],
      },
      {
        id: 'access',
        title: 'Access and accounts',
        intro: 'Simple and strong sign-in.',
        items: [
          'Passkeys and sign-in with a code sent by e-mail',
          'Two-factor authentication mandatory for staff',
          'Per-site permissions for each user',
          'SFTP/SSH accounts, web terminal and file manager',
        ],
      },
      {
        id: 'platform',
        title: 'Platform',
        intro: 'Several servers, one interface, and everything to automate.',
        items: [
          'Several servers in a single panel',
          'Strict isolation from existing Coolify apps',
          'MCP server to drive the panel from AI agents',
          'API tokens and signed webhooks',
          'History exports',
          'External modules in any language',
        ],
      },
    ],
  },

  pricing: {
    title: 'Pricing',
    lead: 'A clear price that depends only on the number of connected servers.',
    calcTitle: 'Estimate your Cloud price',
    calcLabel: 'Number of servers',
    calcResult: 'per month',
    calcIncluded: `$${p.basePrice} for the first ${p.includedServers} servers`,
    calcExtraNone: '· no extra server',
    calcExtraSome: `+ {n} × $${p.extraServerPrice}`,
    faqTitle: 'Frequently asked questions',
    faq: [
      {
        q: 'What is a “server”?',
        a: `A Linux machine (a dedicated server or a VPS) that you rent from the provider of your choice and connect to ${n}. Your sites run on that machine; ${n} Cloud manages it from the panel.`,
      },
      {
        q: 'What is the difference between self-hosted and Cloud?',
        a: `It is the same panel. Self-hosted, you install and maintain it on your server, for free. With Cloud, we run and update the panel; you only bring the servers your sites live on.`,
      },
      {
        q: 'Can I leave at any time?',
        a: `Yes. Your sites stay on your servers, and exports exist: databases, history, backups in your own storage. You can also switch to the self-hosted edition, which is the same software.`,
      },
      {
        q: 'Is my data portable?',
        a: `Yes. Backups can go to your own S3-compatible storage, databases export as .sql.gz and history exports from the panel. The self-hosted edition’s code is public.`,
      },
      {
        q: 'Do prices include taxes?',
        a: 'No. Prices are shown in US dollars, excluding taxes. Taxes may apply depending on your country.',
      },
    ],
  },

  selfHosted: {
    title: 'Self-hosted, free and open source',
    lead: `Install ${n} on your own server, next to Coolify, with a single script. The panel stays under 250 MB of RAM.`,
    commandLabel: 'Install command',
    commandWarning: 'Provisional command, to be finalised: the install script URL is not published yet.',
    copy: 'Copy',
    copied: 'Copied',
    requirementsTitle: 'Requirements',
    requirements: [
      { title: 'Debian or Ubuntu', text: 'Main target, tested. The Red Hat family is supported, less battle-tested.' },
      { title: 'Docker', text: 'The installer can install it for you.' },
      { title: 'Coolify (optional)', text: `${n} runs next to Coolify without touching existing apps.` },
    ],
    stepsTitle: 'In three steps',
    steps: [
      { title: 'Run the script', text: 'One command, on a Debian or Ubuntu server.' },
      { title: 'Open the panel', text: 'With the admin e-mail address given at install time, then add a passkey.' },
      { title: 'Add your sites', text: 'Pick the runtime and version, connect your Git repository or install WordPress.' },
    ],
    repoTitle: 'The code is public',
    repoText: 'Browse the source code, report an issue or suggest an improvement on the repository.',
    repoCta: 'View the repository',
    preferCloud: 'Rather not maintain the panel yourself?',
  },

  security: {
    title: 'Security',
    lead: `The principles behind ${n}. Every risky action is preceded by a backup and can be undone.`,
    principles: [
      {
        id: 'isolation',
        title: 'Isolation',
        text: 'Each environment runs in its own containers. Existing Coolify apps stay strictly isolated and are never touched.',
      },
      {
        id: 'reversible',
        title: 'Everything is reversible',
        text: 'Updates, fixes, imports and restores are preceded by a backup, with automatic rollback on failure.',
      },
      {
        id: 'privilege',
        title: 'Least privilege',
        text: 'Per-site permissions, API tokens read-only by default and never more powerful than their owner.',
      },
      {
        id: 'secrets',
        title: 'Protected secrets',
        text: 'Sensitive values are never displayed again and are masked in logs. Backups are encrypted.',
      },
      {
        id: 'auth',
        title: 'Strong authentication',
        text: 'Passkeys, rate-limited one-time codes, two-factor authentication mandatory for staff.',
      },
      {
        id: 'detect',
        title: 'Detection and remediation',
        text: 'WordPress vulnerabilities ranked by priority and fixed in one click. Malware scanning and restorable quarantine instead of deletion.',
      },
      {
        id: 'audit',
        title: 'Accountability',
        text: 'Sensitive actions, including signing in “as” a customer, are logged. History can be exported.',
      },
      {
        id: 'light',
        title: 'Without weighing sites down',
        text: 'Security must not cost performance: no feature is allowed to slow down hosted sites.',
      },
    ],
    reportTitle: 'Report a vulnerability',
    reportText: 'Found a security issue? Write to us before any public disclosure:',
  },

  legal: {
    title: 'Legal notice',
    notice: 'To be completed. The final legal notice must be written and approved by the site publisher before going live.',
    sections: ['Publisher', 'Publication director', 'Hosting provider', 'Intellectual property', 'Contact'],
  },
  privacy: {
    title: 'Privacy policy',
    notice: 'To be completed. The final privacy policy must be written and approved by the publisher before going live.',
    sections: [
      'Data controller',
      'Data collected',
      'Purposes and legal bases',
      'Retention periods',
      'Processors and transfers',
      'Your rights',
      'Cookies',
    ],
    siteNote: 'This showcase site sets no cookies and loads no third-party scripts.',
  },

  notFound: {
    code: '404',
    title: 'This page does not exist.',
    text: 'The link may be outdated, or the address may contain a typo.',
    back: 'Back to home',
  },
};

export default en;
