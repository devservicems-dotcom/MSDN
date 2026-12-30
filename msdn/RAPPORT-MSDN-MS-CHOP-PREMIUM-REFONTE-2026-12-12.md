# MS CHOP + MSDN DELIVERY — Rapport de refonte

Date : 12 décembre 2026

## 1. Boutique et expérience visuelle

- Refonte du cadre général de MS CHOP : en-tête, navigation, barre latérale, contenu des pages, cartes, champs et boutons.
- Nouveau fond premium bleu clair/bleu nuit, surfaces plus nettes, reliefs légers et animations discrètes.
- Harmonisation du rendu pour le catalogue, les fiches produits, les boutiques, le panier, les commandes, le suivi, les favoris, le compte, le support et l'administration.
- Ajustements responsive pour les petits écrans Android et prise en compte de la préférence `prefers-reduced-motion`.

## 2. Expérience livreur

- Refonte du tableau de bord partenaire : bandeau principal, statistiques, profil, missions, historiques et actions avec un style mobile-first.
- Le livreur s'authentifie avec le compte MSDN existant. Son identifiant Firebase (`uid`) est réutilisé pour l'espace membre et le profil livreur ; aucun compte livreur séparé n'est créé.
- Le nom est repris du profil membre côté serveur. Le numéro déjà présent dans le profil est privilégié ; à défaut, le partenaire doit fournir un numéro de contact.
- L'espace livreur actualise les nouvelles missions et changements d'état toutes les 30 secondes.

## 3. Choix de réception au paiement

Pour une commande contenant un produit physique, l'acheteur peut choisir :

- **Je récupère moi-même** : retrait convenu avec le vendeur, aucune mission livreur n'est créée et aucun frais MSDN de livraison n'est ajouté.
- **Trouver un livreur** : l'acheteur renseigne le pays, la ville, la zone et l'adresse détaillée. Le serveur sélectionne automatiquement un partenaire approuvé, en ligne, compatible avec la zone et ayant une charge raisonnable.

Les commandes numériques ne déclenchent pas de livraison physique. Les anciens ordres sans champ `deliveryMode` conservent le comportement livraison par défaut.

## 4. Comment le colis passe du vendeur au livreur

1. Le paiement est confirmé et la mission est automatiquement proposée au livreur choisi par le serveur.
2. Le livreur accepte la mission. Il voit alors l'adresse et le téléphone de la boutique ainsi que les coordonnées privées nécessaires à sa livraison.
3. Il se rend physiquement chez le vendeur. Le vendeur prépare le colis, vérifie la commande et remet le colis en main propre.
4. Au moment de la remise réelle, le vendeur génère un code à usage unique de 6 chiffres dans son espace vendeur et le communique au livreur en personne.
5. Le livreur saisit le code dans son espace. Le serveur vérifie le code haché, sa validité, son expiration et la limite de tentatives avant de confirmer la prise en charge.
6. Le livreur transporte ensuite le colis à l'adresse de l'acheteur. Le code de réception de l'acheteur reste distinct et n'est communiqué qu'après réception effective.

Le système ne téléporte pas le colis : le vendeur et le livreur doivent organiser et effectuer la remise physique. Le point de retrait et le téléphone de la boutique sont affichés au livreur après acceptation de la mission.

## 5. Coordonnées et confidentialité

- Le vendeur et l'acheteur voient le nom et le numéro du livreur affecté après acceptation de la mission.
- Le numéro est utilisable via le lien d'appel `tel:` ; il n'est pas affiché sur le catalogue public.
- Le livreur ne reçoit les coordonnées privées de l'acheteur et le point de retrait qu'après acceptation.
- Les missions, codes, changements de statut et preuves restent gérés côté serveur après contrôle du jeton Firebase.

## 6. Vérifications exécutées

- `node --check` sur `server/delivery.js` et `server/_delivery-logic.js` : réussis.
- Analyse syntaxique TypeScript/TSX des fichiers source : 179 fichiers parcourus, aucune erreur de syntaxe.
- Analyse PostCSS de `src/styles.css` : réussie.
- `test-delivery-server-security.mjs` : réussi.
- `test-shop-courier-checkout-handover.mjs` : réussi.
- `test-shop-entry-and-app-branding.mjs` : réussi.

## 7. Limite de validation et déploiement

Le build de production n'a pas pu être exécuté dans cet environnement : la commande `npm run build` s'arrête sur `vite: not found`, car les dépendances du projet ne sont pas installées. Le code source et les tests ciblés ont été vérifiés, mais cela ne remplace pas un build complet ni un test avec les services Firebase/Cloudflare réels.

Après récupération du ZIP, il faudra installer les dépendances du projet Shop, lancer les tests/build, puis déployer le frontend Shop et le Worker Membres contenant `server/delivery.js`. Les variables/secrets Firebase et le bucket privé de preuves doivent rester configurés comme dans l'installation MSDN existante. Le ZIP n'a pas été déployé automatiquement sur le domaine.
