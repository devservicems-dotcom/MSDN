# MS DIGITAL NETWORK — dossier de livraison

Cette archive contient les sources des applications MSDN et les documents nécessaires à leur préparation au déploiement.

## À lire dans cet ordre

1. `RAPPORT-FUSION-REPARATIONS-MSDN-2026-12-23.md` — résumé de cette fusion, réparations conservées, tests et limites.
2. `RAPPORT_MAITRE_FINAL_MSDN.md` — inventaire plus large de la plateforme ; lire l'avertissement de version au début du rapport.
3. `INSTRUCTIONS_DEPLOIEMENT_WRANGLER.md` — guide de référence pour les commandes et dossiers de déploiement.
4. `GUIDE-POOL-FOURNISSEURS-IA-DANS-PARAMETRES-2026-12-23.md` — configuration des fournisseurs IA depuis Founder Center ou directement depuis Growth AI.
5. `DIAGNOSTIC-ACCES-MOBILE-4G-2026-12-23.md` — diagnostic et essais d'accès mobile.
6. `docs/MS_Digital_Network_Dossier_Complet_Strategie.pdf` — cahier des charges fourni.

## Important — déploiement

Il n'y a **pas de script global `DEPLOIEMENT_WRANGLER.sh` à la racine** de cette archive. Ne lance pas le wrapper situé dans `shop/MS_DIGITAL_SHOP/scripts/` en supposant qu'il déploie toute la plateforme. Suis `INSTRUCTIONS_DEPLOIEMENT_WRANGLER.md` et déploie chaque Worker depuis son propre dossier.

## Pool IA et accès direct Growth AI

Le coffre central des clés API est disponible depuis Founder Center et depuis **MSDN Growth AI → Paramètres → Fournisseurs IA & clés API**. Les deux interfaces gèrent le même coffre chiffré.

## Diagnostic accès réseau mobile

Consulter `DIAGNOSTIC-ACCES-MOBILE-4G-2026-12-23.md` pour le correctif des hôtes de secours `workers.dev`, l’activation HTTPS déjà appliquée sur Cloudflare et les tests à faire depuis une SIM.

## Limites

L'archive n'est pas une preuve de mise en production. Le déploiement doit être exécuté avec les outils de chaque projet et Wrangler authentifié. Les fonctions externes nécessitant comptes marchands, clés, consentements, contenus réels ou validations opérateurs sont listées explicitement dans le rapport de fusion et les rapports spécifiques.
7. `RAPPORT-REPARATIONS-SHOP-MEMBERS-2026-12-23.md` — suppression synchronisée, partage vers MS CHOP, e-books invités/gratuits et profils modifiables.
8. `GUIDE-DEPLOIEMENT-SHOP-MEMBERS.md` — étapes spécifiques pour publier les changements Shop/Members et activer l'achat invité d'e-books.
