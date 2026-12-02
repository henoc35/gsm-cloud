# Console super-admin Navirack Cloud — API

Serveur de la console d'administration de l'offre cloud : équipe, clients, abonnements, facturation, paiements,
serveurs et panneaux des clients, licences de l'édition Hébergeurs, alertes, journal d'audit. Un seul processus sert
l'API (`/api/…`) et l'interface web construite (`console/web/dist`, avec repli SPA).

Contrat d'API : [`../CONTRACT.md`](../CONTRACT.md).

Pile : Node ≥ 22, Fastify 5, PostgreSQL (`pg`), zod 4, @simplewebauthn/server, @node-rs/argon2, nodemailer ;
PGlite (PostgreSQL embarqué) pour le développement et les tests.

## Démarrer en développement

```bash
npm install                      # à la racine de gsm-cloud (espaces de travail npm)
cd console/api
CONSOLE_OWNER_EMAIL=vous@exemple.com npm run seed -- --demo
npm run dev                      # http://localhost:3100
```

Sans `DATABASE_URL`, les données vont dans `./.data/console` (PGlite). Sans `SMTP_URL`, les e-mails (dont les codes
de connexion) sont écrits dans `./.data/outbox/` — jamais dans le journal du processus. Le prestataire de paiement
`fake` est actif hors production.

Première connexion : saisissez l'adresse du propriétaire, recopiez le code reçu, puis configurez un second facteur
(application d'authentification ou clé d'accès) : il est **obligatoire** pour toute l'équipe.

```bash
npm test          # vitest + PGlite en mémoire
npm run typecheck
npm run build     # dist/ (+ schema.sql)
```

## Variables d'environnement

| Variable | Rôle | Défaut |
|---|---|---|
| `NODE_ENV` | `production` active les contrôles ci-dessous | — |
| `DATABASE_URL` | `postgresql://…` (obligatoire en production) ou `pglite:<dossier>` / `pglite:memory` | `pglite:./.data/console` |
| `APP_KEY` | ≥ 32 caractères, obligatoire en production : chiffre les secrets TOTP, signe les codes et les liens « se connecter en tant que ». Le changer déconnecte tout le monde et invalide les TOTP. | clé de développement |
| `PUBLIC_URL` | origine publique de la console (clés d'accès WebAuthn, liens) | `http://localhost:5180` |
| `PORT`, `HOST` | écoute | `3100`, `0.0.0.0` |
| `TRUST_PROXY` | proxys de confiance pour l'adresse du client (syntaxe Fastify) | `loopback,linklocal,uniquelocal` |
| `COOKIE_SECURE` | cookie `Secure` (`false` seulement en HTTP local) | `true` en production |
| `SESSION_TTL_HOURS` | durée d'une session | `12` |
| `SMTP_URL`, `MAIL_FROM` | relais d'envoi (obligatoire en production) | — |
| `MAIL_OUTBOX` | dossier des e-mails en développement | `./.data/outbox` |
| `WEB_DIST` | interface construite à servir | `../web/dist` |
| `JOBS` | `off` pour ne pas lancer les tâches de fond dans ce processus | actif |
| `LICENCE_PUBLIC_KEYS` | clés **publiques** Ed25519 des licences : `{"gsm-2026-1": "<base64 des 32 octets>"}` (PEM accepté) | `{}` |
| `CONSOLE_OWNER_EMAIL`, `CONSOLE_OWNER_NAME` | premier propriétaire (script `seed`) | — |
| `CONSOLE_ALLOW_DEMO` | `1` pour autoriser `--demo` en production | — |
| `PAYMENT_FAKE` | `1` pour garder le prestataire `fake` en production (déconseillé) | — |
| `FAKE_WEBHOOK_SECRET` | secret des webhooks du prestataire `fake` | `fake-webhook-secret` |

Prestataires de paiement — secrets **uniquement** en variables d'environnement, jamais en base, jamais renvoyés par
l'API (`GET /api/settings` indique seulement `configured: true|false`), jamais journalisés. Un prestataire doit en
plus être activé dans les réglages de la console.

| Prestataire | Variables | Moyens |
|---|---|---|
| Polar | `POLAR_ACCESS_TOKEN`, `POLAR_WEBHOOK_SECRET`, `POLAR_PRODUCT_ID`, `POLAR_SERVER=sandbox\|production` | cartes (USD) |
| Paddle | `PADDLE_API_KEY`, `PADDLE_WEBHOOK_SECRET`, `PADDLE_PRODUCT_ID`, `PADDLE_ENV=sandbox\|production` | cartes |
| Paystack | `PAYSTACK_SECRET_KEY`, `PAYSTACK_WEBHOOK_SECRET` (facultatif, `whsec_…`) | cartes, mobile money (XOF…) |
| CinetPay | `CINETPAY_API_KEY`, `CINETPAY_SITE_ID`, `CINETPAY_SECRET_KEY` | mobile money (XOF) |

URL de notification à déclarer chez chaque prestataire : `https://<console>/api/webhooks/<polar|paddle|paystack|cinetpay>`.
Les quatre adaptateurs sont **[P-1]** : écrits d'après la documentation officielle (URL citées en tête de chaque
fichier de `src/providers/`), pas encore essayés avec un vrai compte.

## Données de démonstration

`npm run seed -- --demo` (ou `node dist/seed.js --demo` dans l'image) ajoute 20 clients (CI, SN, FR ; actifs, en
essai, en retard de paiement, suspendus, fermé), leurs panneaux et serveurs, l'historique de factures et de
paiements en USD (cartes) et en XOF (mobile money), une licence Hébergeurs et des alertes. Tout est marqué
`is_demo`, étiqueté « démo », avec des adresses `@demo.example`. La licence de démonstration est signée par une clé
jetable : elle ne se vérifie avec aucune vraie clé. Refusé en production sauf `CONSOLE_ALLOW_DEMO=1`. Le script est
idempotent.

## Facturation

- Montant d'une période = `base + max(0, serveurs − inclus) × supplément` (plan `cloud-standard` : 10 $ US pour
  3 serveurs, 1,99 $ US par serveur en plus). Serveurs comptés : ceux que le panneau du client déclare, non retirés
  et sortis de l'installation.
- Facturation **à l'avance** : à la fin d'une période (ou d'un essai), la tâche de fond facture la suivante. Les
  crédits du client dans la devise de la facture sont déduits d'abord.
- Relances : tentative à l'émission, puis aux jours `dunning.retry_days` (comptés depuis l'émission, défaut 1, 3, 7).
  Les prestataires sans prélèvement automatique (mobile money, paiement hébergé) reçoivent un rappel à chaque date.
- Suspension `dunning.suspend_after_days` jours après l'échéance (défaut 14) : le panneau passe en **lecture seule**,
  les sites restent en ligne. Le paiement de la facture lève la suspension automatiquement.
- Changement de plan : prorata au centime (crédit de la part non consommée, facturation de la part restante du
  nouveau plan ; la différence est facturée ou créditée). `preview: true` donne le calcul sans rien modifier.
- Montants en centimes entiers ; pour le franc CFA (sans subdivision) aussi : `600000` = 6 000 F CFA. CinetPay
  reçoit des francs entiers arrondis au multiple de 5 supérieur, Paystack des sous-unités (×100).
- Factures numérotées `<préfixe>-<année>-<n° sur 5 chiffres>` (préfixe réglable, `GSMC` par défaut), PDF généré sans
  dépendance (`/api/invoices/:id/pdf`).

## Panneaux des clients

Chaque panneau client est déclaré dans la console (`POST /api/panels`), qui affiche **une seule fois** un jeton
`gsmp_<id>_<secret>` (seul son hachage argon2id est conservé). Le panneau envoie toutes les minutes
`POST /api/ingest/heartbeat` (version, serveurs et métriques) avec `Authorization: Bearer <jeton>` ; la réponse
porte l'état lecture seule et les ordres en attente (mise à jour par étapes, redémarrage). Un serveur sans nouvelles
depuis 10 minutes passe hors ligne avec une alerte.

« Se connecter en tant que » : lien à usage unique valable 60 s vers `https://<panneau>/console-sso?token=…` ; le
panneau le valide par `POST /api/ingest/impersonation/redeem`. Motif obligatoire, audité, visible du client.
**[P-1]** : le côté panneau (route `/console-sso`, envoi des battements) reste à écrire dans le cœur Navirack.

## Licences Hébergeurs

`POST /api/licences` prépare une **demande non signée** (même contenu que celui que signe
`gsm-pro/tools/gsm-licence.mjs`, avec la ligne de commande à lancer sur le poste de signature hors ligne). Le
fichier signé est déposé dans la console, vérifié (Ed25519, clés de `LICENCE_PUBLIC_KEYS`, contenu identique à la
demande), puis téléchargeable. La clé privée ne passe jamais par la console.

## Sécurité

Connexion par code e-mail (6 chiffres, 10 min, 5 essais, limites par adresse et par IP) puis second facteur
obligatoire (TOTP ou clé d'accès) ; nouvelle session (jeton et jeton anti-CSRF) à chaque changement d'étape ;
cookie `gsmc_session` HttpOnly, Secure, SameSite=Strict ; en-tête `X-CSRF` sur toute écriture ; rôles vérifiés à
chaque route (table `PERM` de `src/routes/guard.ts`) ; validation stricte (zod) ; audit de toute écriture (les champs
ressemblant à des secrets sont retirés) ; journal limité à méthode, chemin et adresse ; en-têtes de sécurité
(CSP, HSTS, `nosniff`, `DENY`).

## Déploiement (Docker)

```bash
docker build -f console/api/Dockerfile -t gsm-cloud-console .     # depuis la racine de gsm-cloud
docker run -d --name console -p 3100:3100 \
  -e DATABASE_URL=postgresql://console:…@db/console -e APP_KEY=… -e PUBLIC_URL=https://console.exemple.com \
  -e SMTP_URL=smtp://… -e MAIL_FROM='Navirack Cloud <console@exemple.com>' -e LICENCE_PUBLIC_KEYS='{"gsm-2026-1":"…"}' \
  gsm-cloud-console
docker exec -e CONSOLE_OWNER_EMAIL=vous@exemple.com console node dist/seed.js
```

À placer derrière un proxy HTTPS (Coolify, Caddy, Traefik). Le schéma est créé et mis à jour au démarrage
(migrations idempotentes, version dans `console_meta`). Mémoire mesurée avec PostgreSQL : ~130 Mo (plafond du tas :
160 Mo). En développement, PGlite (PostgreSQL compilé en WebAssembly) consomme nettement plus (~700 Mo) : il n'est
pas destiné à la production.
