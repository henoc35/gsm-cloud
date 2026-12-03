# gsm-cloud (privé)

Ce qui est propre à l'offre cloud de Navirack. Le produit lui-même vit dans le dépôt public `henoc35/gsm-server` ; le cloud utilise l'image qu'il publie, à une version figée.

| Dossier | Contenu | État |
|---|---|---|
| `site/` | Site vitrine (React, pages statiques prérendues, FR/EN) : portail vers `app.<domaine>` | prêt, nom et domaine à fixer dans `site/src/config.ts` |
| `billing/` | Facturation : 10 $ US pour 3 serveurs, 1,99 $ US par serveur en plus ; pilotes de paiement (cartes via un marchand officiel, mobile money) ; relances | à venir |
| `provisioning/` | Création des espaces clients du cloud | à venir |
| `infra/` | Infrastructure et supervision du cloud | à venir |
