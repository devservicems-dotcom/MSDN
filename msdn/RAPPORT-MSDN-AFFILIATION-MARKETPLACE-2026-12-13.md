# Rapport — évolution marketplace multi-rôles et affiliation MSDN

**Date : 13 décembre 2026**  
**Projet :** `msdn_commissions/shop/MS_DIGITAL_SHOP`  
**Méthode :** évolution du projet fourni ; pas de réécriture depuis zéro.

## Fonctions conservées

La base existante est conservée : espace acheteur, catalogue, Centre vendeur, commandes, réclamations, suivi, portail livreur `/shop/livreur`, grilles tarifaires, devis et missions, administration, paiements KomiPay/MoneyFusion et règles de séquestre. Les systèmes Firebase et les intégrations existantes ne sont pas remplacés.

Le même compte Firebase peut utiliser les espaces selon ses droits ; l’accès à l’espace affiliation est disponible pour un compte connecté. Le livreur garde son portail existant.

## Ajouts effectués

1. Le vendeur peut activer l’affiliation pour chaque produit et régler un taux entre 1 et 30 %.
2. Le serveur valide et enregistre ces paramètres, puis les copie dans la fiche publique synchronisée.
3. L’espace affilié crée un code personnel, construit le lien `?ref=CODE`, conserve le dernier code de référence pendant 30 jours sur l’appareil et transmet le code au serveur au paiement.
4. Le serveur refuse les codes inconnus et l’auto-parrainage. Il compte aussi les ouvertures de lien par jour (une fois par code et session navigateur dans l’interface ; statistique indicative, pas un compteur de visiteurs uniques). Il ne calcule une commission que pour les produits dont le vendeur a autorisé l’affiliation.
5. À la confirmation de paiement, une écriture de commission est créée par vendeur/commande. La commission reste en attente jusqu’à la libération normale de la commande ; la création est idempotente.
6. Le montant vendeur net est diminué de la commission dans les calculs du séquestre. Le total brut de la commande reste inchangé pour l’acheteur.
7. L’espace affilié affiche le lien, les ouvertures indicatives, les commissions, les sommes en attente et disponibles, et permet de demander un retrait de 2 000 FCFA minimum.
8. Administration → Finances permet de traiter ces demandes et de renseigner la référence du versement.
9. Les règles Firebase dédiées sont ajoutées dans `shop/firebase/database.rules.json`.

## Règles de calcul

- Le taux est défini par le vendeur pour chaque produit.
- Le taux est appliqué au montant du produit après remise applicable ; le frais de livraison n’est pas commissionné.
- Le vendeur finance la commission à partir de son produit ; aucun supplément affilié n’est ajouté à l’acheteur.
- L’affilié ne peut demander que les commissions libérées, moins ses retraits déjà demandés, approuvés ou payés.
- Le retrait n’est pas automatique : il nécessite un transfert réel et une validation par le fondateur.

## À appliquer avant mise en production

1. Publier les règles `firebase/database.rules.json` dans Firebase Realtime Database.
2. Vérifier que `FIREBASE_SERVICE_ACCOUNT_JSON` est configuré sur le Worker Shop, car les endpoints d’affiliation sont côté serveur.
3. Déployer la nouvelle version Shop sur Cloudflare.
4. Tester avec deux comptes séparés (vendeur/affilié) et une commande réelle contrôlée ; vérifier le total payé, le montant net vendeur, la commission et la libération après livraison ou délai de séquestre.

## Limites inchangées

Le tarif du livreur reste payé directement à réception selon le système existant. Cette archive n’ajoute pas de paiement automatique aux livreurs. Les transferts Mobile Money aux affiliés restent manuels et validés par le fondateur. Le compteur d’ouvertures est indicatif et ne représente pas des visiteurs uniques vérifiés.

## État des tests

Le projet source ne contient pas `node_modules` dans l’environnement de préparation. Le build Vite complet, le lint complet et l’exécution Vitest n’ont donc pas été présentés comme réussis. La vérification finale de cette livraison porte sur la syntaxe des fichiers TypeScript modifiés, la validité JSON, les routes enregistrées, la présence des fonctionnalités et l’intégrité de l’archive ZIP.
