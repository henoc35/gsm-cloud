# gsm-cloud (privé)

Ce qui est propre à l'offre cloud de Navirack. Le produit lui-même vit dans le dépôt public `henoc35/gsm-server` ; le cloud utilise l'image qu'il publie, à une version figée.

| Dossier | Contenu | État |
|---|---|---|
| `site/` | Site vitrine (React, pages statiques prérendues, FR/EN) : portail vers `app.<domaine>` | prêt, nom et domaine à fixer dans `site/src/config.ts` |
| `billing/` | Facturation : 10 $ US pour 3 serveurs, 1,99 $ US par serveur en plus ; pilotes de paiement (cartes via un marchand officiel, mobile money) ; relances | à venir |
| `provisioning/` | Création des espaces clients du cloud | à venir |
| `infra/` | Infrastructure et supervision du cloud | à venir |

## Deployment (Coolify)

`docker-compose.yml` at the root runs the console (`console/api/Dockerfile`, port 3100), its PostgreSQL database
(volume `console-db`) and the marketing site (`site/Dockerfile`, port 8080). In Coolify: Docker Compose build pack,
compose file `/docker-compose.yml`, one domain per service, then the variables listed in the file's header
(`.env.example` for a deployment without Coolify). The schema is migrated and the first owner created at start.

The site also serves the self-hosted edition's one-line scripts:

```bash
curl -fsSL https://<site>/install.sh | sudo bash                    # install, or update when already installed
curl -fsSL https://<site>/uninstall.sh | sudo bash                  # uninstall, keep the data
curl -fsSL https://<site>/uninstall.sh | sudo bash -s -- --purge    # uninstall and delete the data
```
