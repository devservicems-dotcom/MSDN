# Rapport complémentaire — Livreurs, géographie mondiale et sécurité MSDN

**Date : 26 décembre 2026**  
**Archive source :** `MSDN_COMPLETE_PLATFORM_FINAL_2026-12-26 (1).zip`  
**Livraison :** sources modifiées et tests locaux ciblés. **Aucun déploiement de production n’a été réalisé.**

## 1. Évaluation générale

Cette livraison complète les réparations précédentes du parcours de téléchargement numérique MS CHOP et ajoute une expérience commune de sélection géographique, des tarifs par zone de livraison et des avis de livreurs vérifiés. Les changements sont intégrés aux sources de MS CHOP et à l’espace Membres/Delivery.

## 2. Notes des livreurs — système de 5 étoiles

- Ajout d’une sélection interactive de 1 à 5 étoiles dans l’espace Membres/Delivery et dans le suivi de commande MS CHOP (« Mes achats »).
- Le formulaire permet un commentaire facultatif limité à 800 caractères.
- Le serveur n’accepte un avis que si la mission existe, a le statut `delivered` et contient une date de livraison.
- Seuls l’acheteur ou le vendeur associés à cette mission peuvent noter le livreur.
- Une transaction atomique limite à un avis par utilisateur et par mission.
- Les avis publics sont marqués et filtrés comme vérifiés ; le profil affiche la moyenne, le nombre d’avis, les livraisons terminées et un indicateur de réussite.
- L’affichage public du profil reste réservé aux livreurs approuvés et vérifiés.

Un avis ne peut donc pas être créé librement sur un profil sans livraison correspondante.

## 3. Pays, régions, villes et quartiers

### Catalogue local inclus

- **249 pays et territoires** dans le catalogue ISO 3166-1 intégré.
- **5 046 subdivisions administratives** (régions, provinces, États et subdivisions équivalentes) dans le catalogue ISO 3166-2 inclus.
- Les pays sont recherchables par leurs libellés français et anglais ; les subdivisions proposées sont filtrées par pays.
- Les utilisateurs peuvent saisir manuellement une région si elle ne figure pas dans la liste.

### Recherche de villes et quartier exact

- Les suggestions de villes/communes sont recherchées à la demande avec l’API de géocodage Open-Meteo et filtrées par code pays.
- L’utilisateur peut conserver ou saisir manuellement le nom exact d’une ville lorsque la recherche ne trouve pas de correspondance.
- Le champ **« Quartier / secteur exact »** est une saisie libre : le texte original est conservé et affiché, et sert au rapprochement du tarif du livreur.
- La comparaison des zones normalise la casse, les espaces et les accents, sans remplacer l’orthographe saisie à l’écran.

**Limite à connaître :** le projet ne contient pas une base statique exhaustive de chaque ville, village, quartier ou adresse de la planète. Les villes sont suggérées par un service de géocodage en ligne ; les petites localités non retournées peuvent être saisies manuellement. Les quartiers ne sont pas présélectionnés dans un catalogue mondial : ils sont saisis exactement par l’utilisateur.

## 4. Couverture et tarifs des livreurs

- Le profil et la demande de livraison portent désormais les champs pays, région/province/État, ville/commune et quartier/zone.
- Les tarifs d’un livreur peuvent être définis par pays, région, ville et quartier précis, avec une option de couverture de toute la ville (`Tous les quartiers`).
- Les contrôles de devis et d’attribution automatique recherchent un tarif compatible avec la destination saisie.
- Un livreur peut être retenu dans un autre pays ou une autre région uniquement s’il a publié un tarif explicite couvrant cette destination.
- Les anciens tarifs sans région sont conservés pour compatibilité, mais leur portée est limitée à la région du profil du livreur ; ils ne deviennent pas des tarifs mondiaux par défaut.
- Le profil, les missions et les vues client affichent le quartier exact, puis la ville, la région et le pays.

## 5. Réparations de sécurité et de livraison MS CHOP conservées

- Un téléchargement exige un droit de bibliothèque actif et un paiement `paid` qui contient précisément le produit numérique demandé.
- Le droit d’accès doit correspondre au même identifiant de paiement que la commande concernée.
- Les chemins Firebase Storage sont limités au dossier attendu du vendeur et du produit ; les identifiants Cloudinary sont contrôlés.
- Le proxy de téléchargement ne suit qu’un nombre limité de redirections HTTPS dont chaque destination est validée ; les hôtes non autorisés, les autres buckets et les URL contenant des identifiants sont rejetés.
- Une demande de téléchargement mal formée ou trop volumineuse est rejetée.
- La révocation de l’URL temporaire du fichier téléchargé est différée afin de ne pas interrompre le navigateur mobile.
- Une commande numérique n’est pas marquée livrée par un simple clic sur « reçu » : le serveur enregistre la récupération du fichier après transmission du contenu.
- Dans un panier mixte, tous les fichiers numériques doivent être récupérés avant la confirmation finale du colis physique.
- Une réclamation ouverte prend la priorité dans le suivi et bloque la confirmation de réception. Le motif « Commande non reçue » ne peut pas être utilisé après confirmation de réception ; le motif « Fichier ou accès indisponible » reste possible.

## 6. Règles Firebase du répertoire staff

Les copies de règles de MS CHOP, Membres et Fondateur sont synchronisées. La lecture du parent `msdn/v3/shop/staff` est réservée à l’UID administrateur principal déjà présent dans le projet. La lecture d’un enregistrement enfant `$uid` est autorisée à son titulaire et à cet administrateur. Les valeurs `read: false` et `write: false` à la racine restent en place.

**Déploiement requis :** sauvegarder les règles actuellement publiées, vérifier l’identifiant du projet Firebase, puis publier la copie destinée au bon projet. Le fichier source ne modifie pas à lui seul les règles distantes.

## 7. Vérifications exécutées

### Tests Membres / Delivery réussis

Les scripts suivants ont été exécutés avec succès :

- `test-delivery-logic.mjs`
- `test-delivery-coverage-profile.mjs`
- `test-global-geography-delivery.mjs`
- `test-public-courier-profile-reviews-email.mjs`
- `test-shop-courier-tariff-checkout.mjs`
- `test-shop-courier-checkout-handover.mjs`
- `test-shared-firebase-rules.mjs`

Ils couvrent notamment les 249 pays/territoires, les 5 046 subdivisions, les zones multi-pays, les tarifs, les avis post-livraison, les profils publics et la cohérence des règles partagées.

### Vérifications TypeScript et comportementales réussies

- Transpilation syntaxique de 20 fichiers TypeScript/TSX modifiés ou concernés.
- Vérification TypeScript stricte de `global-geography.ts`, `shop-download-security.ts`, `shop-logic.ts` et `order-tracking.ts`.
- Tests comportementaux ciblés : paiement exact du produit, refus d’un autre produit, chemins de stockage, redirections, commandes mixtes, motifs de réclamation et statut de suivi.
- `node --check` réussi sur les fichiers JavaScript Delivery concernés.
- Validation JSON des règles Firebase et contrôle de leur synchronisation.
- Intégrité de l’archive ZIP contrôlée après création.

## 8. Limites et actions restantes avant production

1. **Pas de publication distante :** les Workers Cloudflare, règles Firebase et assets web doivent encore être déployés depuis les comptes du propriétaire.
2. **Pas de transaction réelle testée :** aucun paiement ou retrait réel MoneyFusion/KomiPay, aucune vérification Cloudinary/Firebase Storage en production ni scénario réel d’expédition n’a été joué.
3. **Build MS CHOP et suite Vitest complète :** non exécutés, car `node_modules` et les dépendances locales ne sont pas présents dans l’archive de travail. Les fichiers de test ajoutés ont été vérifiés syntaxiquement, mais pas exécutés par Vitest.
4. **Dépendances :** un ancien rapport indiquait 29 vulnérabilités dans des dépendances Membres/Fondateur (23 modérées, 4 élevées, 2 critiques). Ce relevé historique n’a pas été réactualisé ni résolu intégralement dans ce travail. Il faut lancer un audit de dépendances à jour avant production.
5. **Réglages Cloudflare hors code :** WAF, Bot Fight Mode, Managed Challenge, Under Attack et limites de débit ne sont pas contenus dans l’archive et n’ont pas été modifiés.
6. **Catalogue des villes :** la recherche dépend d’un service en ligne ; une absence de réponse réseau n’empêche pas la saisie manuelle. Elle ne garantit pas la liste exhaustive de chaque village ou quartier.
7. **Commandes historiques :** les achats anciens dont les identifiants de paiement ou métadonnées de fichiers sont incomplets devront être contrôlés au cas par cas. Ne pas attribuer de droit de téléchargement uniquement en modifiant manuellement un statut.

## 9. Ordre de déploiement conseillé

1. Garder une copie de sauvegarde de l’archive et des règles Firebase actuelles.
2. Installer les dépendances selon les lockfiles du projet, puis exécuter le build et les tests complets MS CHOP, Membres et Fondateur.
3. Examiner et traiter les vulnérabilités de dépendances avant publication.
4. Déployer les Workers et les assets concernés avec les secrets et bindings de production conservés ; ne pas remplacer ou supprimer les secrets existants.
5. Publier les règles Firebase après validation de l’UID administrateur et du projet ciblé.
6. Faire un test de bout en bout avec comptes de test : création d’un profil livreur, tarif par zone, devis, commande physique, livraison, avis 1–5 étoiles, achat et téléchargement numérique, panier mixte et réclamation.
7. Vérifier la recherche de ville en ligne et le fonctionnement de la saisie manuelle lorsque le service géographique est indisponible.

**Conclusion :** les sources contiennent maintenant les ajouts de notation par étoiles, de localisation internationale structurée et de tarifs de livraison par zone, ainsi que les renforcements ciblés de sécurité MS CHOP décrits dans ce rapport. Cette livraison est une version source corrigée et contrôlée localement ; elle ne constitue ni un déploiement, ni un audit de sécurité exhaustif, ni une certification de production.
