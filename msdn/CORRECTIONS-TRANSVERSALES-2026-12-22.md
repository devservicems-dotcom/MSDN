# MSDN — Corrections transversales et livraison

Date : 22 décembre 2026

## 1. Règles de retrait harmonisées

- Espaces Membres et Fondateur : minimum demandé au Niger fixé à **2 000 FCFA**.
- UEMOA : minimum de **2 000 FCFA** conservé.
- Autres pays africains couverts : minimum de **3 000 FCFA** conservé.
- MS CHOP (vendeurs et affiliés) : minimum de **1 000 FCFA**.
- Frais de plateforme : **10 % de chaque retrait demandé**, calculés séparément du montant brut. Le net affiché et transmis correspond au brut moins les frais arrondis au FCFA supérieur.
- Les demandes de retrait MS CHOP réservent le montant brut dans le registre des demandes ; les demandes en attente et déjà réglées restent prises en compte pour éviter le double retrait. Un refus libère le montant réservé.
- Le prix de création des boutiques supplémentaires est une règle distincte : il n'a pas été changé par cette correction.

## 2. WORK & EARN et permissions

- Les droits de WORK & EARN sont contrôlés côté serveur à partir des permissions effectives du compte.
- Les personnes avec un droit global de revue conservent la vue globale ; les autres ne voient et ne valident que les dossiers correspondant aux permissions de leur catégorie, en plus de leurs propres dossiers.
- Des profils cumulables ont été ajoutés pour les missions Applications, Formations, Tutoriels/Vidéos, E-books, Marketplace/Livraison et Assistance/Litiges.
- Pour les missions Applications, le profil accorde les deux permissions nécessaires : `apps.manage` et `msdn.content.manage`.
- Les règles Firebase Membres, Fondateur et MS CHOP ont été resynchronisées. Le test partagé confirme que les trois fichiers complets sont identiques et que le fragment Shop correspond toujours au nœud Shop publié.

## 3. Visibilité publique de MS CHOP

- La présentation des boutiques publiques suit une fiche centrée : logo rond, nom, badge si vérifié, vendeur et pays, description, indication de vidéo, bouton d'ouverture et aperçu des produits.
- Les compteurs de ventes et le tri « meilleures ventes » ne sont plus proposés dans les vues publiques.
- Le profil public remplace l'indicateur « Ventes » par le pays.
- Les informations de vente restent disponibles dans l'espace privé du vendeur ; elles ne sont pas supprimées des outils de gestion privés.

## 4. Refonte visuelle transversale

- Ajout d'une feuille de finition responsive commune sur toutes les pages HTML publiques Membres et Fondateur.
- Ajout d'ajustements visuels dans MS CHOP, le gestionnaire IA et l'application Growth : cartes, formulaires, boutons, états de focus, espacements, petits écrans et réduction des animations.
- Le portail Delivery de cette livraison réutilise l'interface Shop exposée par son Worker ; il n'a pas été présenté comme une interface frontend indépendante.

## 5. Applications et contenus inclus

L'archive conserve le projet complet fourni, notamment : Membres, Fondateur, MS CHOP, Delivery, Founder MCP, MSDN AI Growth, MSDN AI Manager, Android, scripts partagés, configurations et documentation.

## 6. Vérifications exécutées

Tests ciblés exécutés avec succès :

- Founder : `smoke-founder.mjs`, `test-work-earnings.mjs`, `test-founder-refresh.mjs`, `test-withdrawal-review-wiring.mjs`, `test-budget-and-review-modals.mjs`, `test-msdn-v70-ui.mjs`, `test-msdn-v72-visual-repairs.mjs`.
- Membres : `test-public-stats-privacy.mjs`, `test-v117-visual-repairs.mjs`, `test-final-ui-shell.mjs`, `test-wallet-withdraw-page.mjs`, `test-withdrawal-ui-network.mjs`, `test-withdrawal-debit-at-submit.mjs`, `test-shared-firebase-rules.mjs`, `test-withdraw-country-coverage-54.mjs` (mis à jour pour refléter le nouveau minimum de 2 000 FCFA au Niger).
- Règles Firebase partagées : `test-unified-firebase-rules.mjs` — réussi après resynchronisation des trois copies.
- Les fichiers JavaScript modifiés ont passé `node --check` ; les deux fichiers Firebase JSON ont été analysés ; les composants TypeScript/TSX modifiés ont passé une transpilation de vérification syntaxique.
- Les pré-builds de configuration Membres et Fondateur passent.

## 7. Limites de validation à connaître

Cette livraison est un paquet source corrigé, pas une certification de production ni un déploiement Cloudflare. Les dépendances de compilation ne sont pas installées dans l'environnement de vérification : `esbuild` et `firebase-admin` manquent, les builds complets et les suites intégrales Membres/Fondateur se sont donc arrêtés sur ces dépendances. La compilation Vite/Vitest de MS CHOP et Growth n'a pas pu être exécutée sans leurs dépendances.

Aucun paiement réel n'a été déclenché et aucun Worker n'a été déployé depuis cette session. Il reste à exécuter, après installation des dépendances et configuration des secrets, les builds complets, les tests Firebase/Cloudflare, puis un retrait réel de faible montant avec chaque opérateur activé. Les méthodes sans identifiants/fournisseurs actifs restent soumises à la validation du Fondateur.
