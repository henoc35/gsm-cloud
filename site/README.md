# Site vitrine Navirack

Site public de Navirack (panneau d'hébergement mutualisé au-dessus de Coolify) : présentation, fonctionnalités, tarifs, édition auto-hébergée, sécurité, pages légales.

- React 19 + Vite 6 + TypeScript + Tailwind CSS 4, icônes lucide-react.
- **100 % statique** : chaque page est prérendue en HTML au build. Aucun appel réseau côté navigateur, aucun cookie, aucun script tiers, police système.
- **Îlots interactifs** : seuls la calculatrice de prix (Tarifs) et le bouton « Copier » (Auto-hébergé) sont hydratés par React. La page Hébergeurs charge en plus un petit script sans React pour son formulaire (1,3 Ko gzip). Les autres pages ne chargent qu'un script de 0,8 Ko (gzip).
- Français par défaut (`/…`), anglais sous `/en/…`.

## Prérequis

Node.js 20 ou plus récent, npm.

## Développer

```sh
npm install
npm run dev        # http://localhost:5173
```

En développement, `index.html` est servi sans prérendu : utilisez `npm run build && npm run preview` pour voir le site tel qu'il sera publié (toutes les pages, `/en/…`, 404).

## Construire

```sh
npm run build      # vérification TypeScript + build client + build SSR + prérendu
npm run preview    # sert dist/ sur http://localhost:4173
```

Le build produit `dist/` :

```
dist/
  index.html, fonctionnalites/, tarifs/, auto-heberge/, securite/, hebergeurs/, mentions-legales/, confidentialite/
  en/ (index.html, features/, pricing/, self-hosted/, security/, hosting-providers/, legal-notice/, privacy/, 404.html)
  404.html, sitemap.xml, robots.txt, favicon.svg, og-image.png
  assets/ (CSS et JS avec empreinte dans le nom : cache long possible)
```

Le prérendu est fait par `scripts/prerender.mjs` (react-dom/server `renderToString`, sans dépendance supplémentaire). Il génère aussi `sitemap.xml` (avec les alternatives de langue) et remplit l'adresse du sitemap dans `robots.txt`.

## Changer le nom ou le domaine

Tout est centralisé dans **`src/config.ts`** :

| Clé | Rôle |
|---|---|
| `productName` | nom affiché partout (titres, textes, balises Open Graph) |
| `domain` | domaine du site vitrine (URL canoniques, sitemap, robots, commande d'installation) |
| `appUrl` | adresse du panneau Cloud (`/login`, `/signup`) |
| `repoUrl` | dépôt de l'édition auto-hébergée |
| `contactEmail` | adresse de contact et de signalement de vulnérabilités (**à remplacer**) |
| `contactEndpoint` | URL qui reçoit en POST le formulaire de la page Hébergeurs (vide par défaut : le formulaire prépare un e-mail `mailto:` vers `contactEmail`). Le service doit accepter `application/x-www-form-urlencoded`, autoriser l'origine du site (CORS) et ignorer les envois dont le champ piège `website` est rempli |
| `pricing` | prix de base, serveurs inclus, prix par serveur supplémentaire (USD, hors taxes) |

Puis relancer `npm run build`.

Exception : l'image de partage `public/og-image.png` (1200 × 630) est un fichier fixe portant le nom « Navirack ». Après un changement de nom, modifiez `public/og-image.svg` puis régénérez le PNG, par exemple :

```sh
rsvg-convert -w 1200 -h 630 public/og-image.svg -o public/og-image.png
```

## Textes et traductions

Tous les textes sont dans `src/i18n/fr.ts` et `src/i18n/en.ts` (même structure, vérifiée par TypeScript). Les chemins des pages par langue sont dans `src/routes.ts`.

Les pages **Mentions légales** et **Confidentialité** ne contiennent qu'une structure marquée « À compléter » : aucun texte juridique n'a été rédigé. Il faut les remplir (`legal` et `privacy` dans les dictionnaires, ou remplacer `src/pages/Placeholder.tsx`) avant la mise en ligne.

La commande d'installation affichée (`curl -fsSL https://<domaine>/install.sh | sudo sh`) est **provisoire** et signalée comme telle sur la page : à finaliser quand le script sera publié à cette adresse.

## Déployer

Le contenu de `dist/` est un site statique : n'importe quel serveur web convient.

### Sur Coolify

Déployez le dépôt comme un site statique : dossier de base `site/`, installation `npm ci`, build `npm run build`, dossier à publier `dist`, puis associez le domaine choisi (le même que `domain` dans `src/config.ts`).

Les noms exacts des écrans et des options varient selon la version de Coolify : reportez-vous à sa documentation officielle. À défaut, une image nginx servant `dist/` avec la configuration ci-dessous convient.

### Avec nginx (ou tout serveur statique)

```nginx
root /var/www/site/dist;
location / {
    try_files $uri $uri/ =404;
}
location /en/ {
    try_files $uri $uri/ =404;
    error_page 404 /en/404.html;
}
error_page 404 /404.html;
location /assets/ {
    add_header Cache-Control "public, max-age=31536000, immutable";
}
```

## Structure du code

```
src/
  config.ts            nom, domaine, adresses, tarifs (point unique de configuration)
  routes.ts            pages et chemins par langue
  i18n/                fr.ts, en.ts, context.tsx, format.ts
  components/          en-tête, pied de page, illustration SVG, cartes des éditions, îlots
  islands/             registre et hydratation des îlots interactifs
  pages/               Accueil, Fonctionnalités, Tarifs, Auto-hébergé, Sécurité, Hébergeurs, pages légales, 404
  contact-form.ts      validation et envoi du formulaire Hébergeurs (sans React, chargé sur cette page seulement)
  entry-client.ts      charge React uniquement si la page contient un îlot
  entry-server.tsx     rendu HTML utilisé au build
scripts/prerender.mjs  génération des pages, sitemap.xml, robots.txt
public/                favicon, image Open Graph, modèle robots.txt
```
