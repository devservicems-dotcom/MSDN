# Livraison MSDN — déploiement Wrangler du 9 décembre 2026

Le projet original a été extrait, construit et publié avec Wrangler. Les cinq applications présentes dans l’archive sont en ligne.

## Applications publiées

- **Espace Membres** — `msdn-membres` — https://msdn-membres.msdigitalnetwork.workers.dev
  - Version : `40714422-b8a6-48b5-8de1-76e3818a6a86`
- **Espace Fondateur** — `msdn-fondateur` — https://msdn-fondateur.msdigitalnetwork.workers.dev
  - Version : `5b33674c-647d-43c8-aad0-0b1e3b6159af`
- **Connecteur MCP Fondateur** — `msdn-founder-mcp` — https://msdn-founder-mcp.msdigitalnetwork.workers.dev
  - Version : `5766b7aa-4c5d-4609-b00b-3a02f4db7bf6`
- **Gestionnaire IA** — `msdn-ai-manager` — https://msdn-ai-manager.msdigitalnetwork.workers.dev
  - Version : `274ff620-5249-49b9-99bc-dfc8d3cf73f5`
- **Boutique MS CHOP** — `ms-chop` — https://ms-chop.msdigitalnetwork.workers.dev
  - Version : `5b91e43c-d646-49d0-8c5b-55333650908e`
  - Route conservée : `https://msdigitalnetwork.site/shop*`

Les routes publiques suivantes ont répondu `200` après publication :

- `https://msdigitalnetwork.site/`
- `https://msdigitalnetwork.site/utilisateur/`
- `https://msdigitalnetwork.site/fondateur/`
- `https://msdigitalnetwork.site/shop/`
- `https://msdn-ai-manager.msdigitalnetwork.workers.dev/`
- `https://msdn-founder-mcp.msdigitalnetwork.workers.dev/health`

## Vérifications effectuées

- Build du Worker Membres : réussi.
- Build du Worker Fondateur : réussi.
- Build de la boutique : réussi.
- Tests de la boutique : **114 tests réussis sur 114**.
- Déploiement Wrangler des cinq applications : réussi.
- Les variables Cloudflare existantes ont été conservées avec `--keep-vars`.
- Les données Firebase, les comptes existants et les règles Firebase n’ont pas été supprimés ni migrés pendant cette opération.
- Aucun secret Cloudflare ou Firebase n’est inclus dans cette archive.

## Contenu fonctionnel conservé

L’archive conserve les applications Membres, Fondateur, MS CHOP, AI Manager et Founder MCP, ainsi que leurs Workers, interfaces statiques, configurations Wrangler, règles Firebase, migrations et rapports précédents. Les modules de permissions, de travaux et gains, de validation, de budget et d’historique présents dans le projet original restent dans les fichiers source livrés.

Les montants et les secrets de production ne sont pas inventés dans les sources. Les barèmes, les revenus nets et le budget de rémunération doivent continuer à être alimentés par les données réelles et les paramètres administrés côté serveur.

## Déploiement depuis Android

Après téléchargement et extraction de l’archive dans Termux ou un terminal Linux :

```bash
cd msdn/shop/MS_DIGITAL_SHOP
pnpm install
pnpm build
npx wrangler@4.172.1 deploy --keep-vars

cd ../../security/msdn-project/member
npm ci
npx wrangler@4.172.1 deploy --keep-vars

cd ../founder
npm ci
npx wrangler@4.172.1 deploy --keep-vars

cd ../founder-mcp
npx wrangler@4.172.1 deploy --keep-vars

cd ../msdn-ai-manager
npx wrangler@4.172.1 deploy --keep-vars
```

Le jeton Cloudflare doit être fourni à Wrangler par l’environnement du terminal. Les secrets applicatifs doivent rester configurés dans Cloudflare et ne doivent pas être collés dans le terminal partagé ou dans l’archive.

## Points restant à vérifier en production

Les paiements réels, les webhooks, Gmail, Telegram, Google Drive, Cloudinary, les notifications push et les fournisseurs IA nécessitent leurs comptes, autorisations et secrets de production. Ils n’ont pas été déclenchés pendant ce déploiement.

Les builds Membres et Fondateur ont signalé 29 vulnérabilités npm dans leurs dépendances installées. Aucune mise à jour forcée n’a été appliquée pour éviter une rupture de compatibilité. Une revue séparée des dépendances est nécessaire avant d’utiliser `npm audit fix --force`.

Les parcours authentifiés doivent être contrôlés avec les vrais comptes fondateur, cofondateurs et membres. Les tests publics et les tests unitaires de la boutique ont été exécutés ; aucun paiement ni envoi réel n’a été effectué.


## Mise à jour de sécurité et de visibilité — 9 décembre 2026

Le script tiers `https://n6wxm.com/vignette.min.js` a été retiré de toutes les pages publiques Membres et Fondateur ainsi que de la boutique. Le code dynamique Monetag de MS CHOP a aussi été supprimé. Cette décision réduit l’exposition à un fournisseur publicitaire dont le propriétaire n’a pas pu être vérifié indépendamment. Une discussion publique le présente comme une infrastructure publicitaire et mentionne une classification RiskWare au moment de la discussion [1]. ScamDoc affiche un score moyen et un propriétaire Whois non identifiable [2]. Les éléments détaillés sont conservés dans `n6wxm-external-findings.md`.

Les tests de régression qui imposaient encore ce script ont été corrigés pour vérifier son absence. Deux fichiers `.env.example` ont été ajoutés pour Membres et Fondateur. Ils ne contiennent aucun secret et documentent la nécessité d’utiliser la même paire VAPID côté notifications Android.

Les résultats exécutés après correction sont les suivants : le build Membres est réussi, le build Fondateur est réussi, le build MS CHOP est réussi, la suite complète Membres est réussie, la suite complète Fondateur est réussie et MS CHOP compte 114 tests réussis sur 114. Les commandes de déploiement ont utilisé `npx wrangler@4.172.1 deploy --keep-vars`.

Les nouvelles versions publiées sont `ms-chop` `ba654361-a685-40f1-8192-12ee7c92e8bc`, `msdn-membres` `be86987f-44e6-46a8-befb-b9486c1fb736` et `msdn-fondateur` `3b49e38a-596c-4abb-b62f-8c1b6a15b024`. Les trois autres applications n’ont pas été modifiées lors de cette correction et leurs versions précédentes restent celles indiquées plus haut.

Le contrôle HTTP public a confirmé un statut `200` pour les pages indexables, les pages conseils, la boutique, `sitemap.xml`, `robots.txt` et `llms.txt`. Les 15 URL du sitemap principal et les 2 URL du sitemap boutique répondent `200`. Une route inconnue de contrôle répond `404`. Aucun des contenus HTTP vérifiés ne contient encore `n6wxm.com` ou `vignette.min.js`.

Les paiements réels, les webhooks et les parcours authentifiés avec les comptes de production n’ont pas été exécutés. Google Search Console n’a pas été utilisé ; la soumission du sitemap doit être faite par le propriétaire depuis son compte Google avec `https://msdigitalnetwork.site/sitemap.xml`.

### Références

[1]: https://forums.malwarebytes.com/topic/336649-request-to-remove-false-positive-classification-on-our-domains/ "Discussion publique Malwarebytes sur les domaines publicitaires et la classification RiskWare"
[2]: https://www.scamdoc.com/view/2731940 "Fiche ScamDoc de n6wxm.com"
