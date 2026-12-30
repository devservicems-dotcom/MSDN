# Livraison finale MSDN — correction du badge et déploiement

Date : 9 décembre 2026

## Cause corrigée

La Boutique contenait un effet React dans `ShopContext.tsx`. Dès qu’un utilisateur était connecté et qu’aucun enregistrement de badge n’était trouvé, cet effet appelait automatiquement l’action serveur `badge_claim`. Une connexion ou une création de compte pouvait donc activer le premier badge bleu sans action volontaire de l’utilisateur.

L’effet automatique a été supprimé. La Boutique continue de lire et d’afficher les badges existants. L’activation d’un badge ne peut plus être déclenchée par la simple authentification.

L’espace Membres ne contient aucun appel `badge_claim` ni `badgeFirstFree`. Son badge Partenaire est affiché uniquement lorsque le profil possède un statut Partenaire approuvé, un Pass VIP actif et un plan Partenaire actif non expiré. Le test statique vérifie désormais ces deux garanties.

## Tests exécutés

- Tests unitaires Boutique : 22 fichiers, 118 tests réussis.
- Assertion statique Boutique : aucun `badge_claim` ni garde `msds-badge-claim-*` dans `ShopContext.tsx`.
- Test statique Membres `security/msdn-project/member/scripts/test-auth-email-fixes.mjs` : réussi.
- Build de production Boutique : réussi avec Vite/Nitro Cloudflare.
- Les cinq déploiements Wrangler : réussis avec `--keep-vars`.
- Contrôles HTTP après publication : toutes les URL vérifiées répondent HTTP 200.

## Versions publiées

| Worker | Version | URL de contrôle |
|---|---|---|
| `ms-chop` | `9defd1dc-4140-412e-8e02-79fdeb0cea32` | https://ms-chop.msdigitalnetwork.workers.dev |
| `msdn-membres` | `ad857c8a-73cf-4aed-b65a-476abc63468b` | https://msdn-membres.msdigitalnetwork.workers.dev |
| `msdn-fondateur` | `0ad10e71-07a0-4575-bb1f-3fd39eaee66d` | https://msdn-fondateur.msdigitalnetwork.workers.dev |
| `msdn-founder-mcp` | `038881ca-805d-46b4-8221-0f1711ca9186` | https://msdn-founder-mcp.msdigitalnetwork.workers.dev |
| `msdn-ai-manager` | `8dd1224c-10c3-4a33-8b28-9187eaa6d785` | https://msdn-ai-manager.msdigitalnetwork.workers.dev |

Les routes officielles contrôlées sont `https://msdigitalnetwork.site/shop/` et `https://msdigitalnetwork.site/utilisateur/`. Elles répondent également HTTP 200.

## Archive livrée

L’archive finale contient les cinq Workers et leurs sources. Elle exclut les dépendances `node_modules`, les sorties `.output`, `.wrangler`, `dist`, `coverage`, les caches, les journaux, les archives précédentes et les secrets de production. Les variables Cloudflare sont restées conservées côté compte grâce à `--keep-vars` et ne sont pas incluses dans le ZIP.
