# MSDN DELIVERY — Étape 1

Date : 12 décembre 2026

## Objectif de cette livraison

Intégrer le premier parcours de livraison dans l'application MSDN existante, sans créer un compte séparé ni déplacer l'administration vers Shop. L'administration des livreurs et des litiges reste dans MSDN Fondateur. Le GPS ne fonctionne qu'après une action et un consentement explicites du livreur.

## Fonctions intégrées

### Application Membres

- Nouvelle rubrique **MSDN DELIVERY** dans le menu de l'espace membre.
- Demande pour devenir livreur, avec nom, téléphone, ville et zone ; le compte reste en attente de validation.
- Activation/désactivation de la disponibilité du livreur après approbation.
- Affichage des commandes physiques payées appartenant au vendeur connecté.
- Proposition de mission à un livreur vérifié et disponible ; accepter ou refuser.
- Confirmation de prise en charge du colis.
- Transfert vers un autre livreur disponible ; le premier livreur et le remplaçant gardent chacun une trace de la mission.
- Le remplaçant doit accepter. Si le colis avait déjà été récupéré, le premier livreur doit confirmer la remise physique avant la prise en charge par le remplaçant.
- GPS désactivé par défaut ; activation par confirmation visible et permission du navigateur, avec arrêt possible à tout moment.
- Affichage de la dernière position connue avec son horodatage ; ouverture d'OpenStreetMap pour la visualiser.
- Code de réception à six chiffres produit à la demande par l'acheteur, conservé sous forme hachée côté serveur, valable 30 minutes et limité à cinq tentatives.
- Confirmation de remise par le livreur, avec mise à jour atomique de l'état de la commande Shop et de la mission.
- Ouverture d'un litige avec motif et explication.

### MSDN Fondateur

- Nouvelle rubrique **MSDN DELIVERY & SECURITY**, réservée au Fondateur principal.
- Vue d'ensemble des livreurs, des missions, des livraisons actives/terminées et des litiges.
- Actions d'approbation, refus, suspension et réactivation des profils livreurs.
- Décision de litige obligatoire avec justification enregistrée.
- Appels transmis au Worker Membres par le binding Cloudflare `MEMBER` déjà présent dans la configuration Fondateur. Le Worker Membres refait la validation du jeton Firebase et de l'UID Fondateur : masquer la rubrique dans le navigateur ne suffit pas à obtenir l'accès.

## Architecture et sécurité

- Endpoint membre : `POST /fn/delivery`.
- Endpoint proxifié depuis Fondateur : `POST /fn/delivery-admin`.
- Données livraison : `msdn/v3/delivery` dans la Realtime Database existante.
- Commandes source : `msdn/v3/shop`.
- Validation serveur du jeton Firebase avec vérification de révocation et blocage des comptes suspendus.
- Écritures Firebase côté serveur ; les règles publiques ne sont pas ouvertes.
- L'index de commande est protégé par une transaction Firebase lors de l'attribution et du transfert, afin de refuser deux missions actives simultanées sur une même commande.
- Les positions ne sont accessibles qu'aux participants concernés et restent marquées comme anciennes si elles ne sont plus actualisées.
- Le GPS n'est pas présenté comme une preuve de livraison. La preuve de cette première étape est le code acheteur.
- Aucun remboursement, séquestre ou mouvement d'argent KomiPay n'est créé par ce module.

## Configuration nécessaire

Aucune nouvelle clé API ni nouvelle variable Cloudflare n'a été ajoutée. Conserver les secrets Firebase déjà utilisés par les Workers :

- `FIREBASE_DATABASE_URL`
- `FIREBASE_SERVICE_ACCOUNT_JSON`

Le Worker Fondateur doit conserver le service binding `MEMBER` qui pointe vers `msdn-membres` en production. L'UID du Fondateur principal est contrôlé côté serveur à partir de `FOUNDER_OWNER_UID`, `ADMIN_UID`, `FOUNDER_UID` ou de la valeur de secours existante du projet.

## Contrôles exécutés

- 29 vérifications métier dédiées : OK.
- 25 assertions statiques de sécurité et de raccordement Worker : OK.
- Contrôles CORS, références KomiPay, synchronisation des missions Fondateur/Membres, tutoriel, droits Partenaire, adaptateur Realtime Database, intégrité des imports/JSON, shell membre, Web Push, règles Firebase partagées, TOTP et shell mobile : OK.
- Audit d'intégrité : 268 fichiers JavaScript inspectés, imports locaux résolus et JSON valides.
- Vérifications de syntaxe Node.js sur les principaux fichiers serveur et interface Membres/Fondateur : OK.

Ces contrôles sont des tests locaux et statiques. Les dépendances `node_modules` ne sont pas présentes dans l'archive de travail ; le build complet et la suite intégrale ne sont donc pas déclarés réussis. Deux contrôles préexistants de l'archive demandent aussi une vérification séparée : le test de thème public attend une feuille bleue sur la page d'accueil racine, et le test de partage attend des fichiers `.env.example` absents de cette archive.

## Limites restantes avant une mise en production complète

- Ajouter les preuves alternatives contrôlées lorsqu'un acheteur ne peut pas utiliser le code.
- Ajouter les rappels d'échéance, retards et relances lorsque l'acheteur ne confirme pas la réception.
- Compléter les procédures de non-réception, d'absence d'acheteur, d'escalade et d'appel après décision du support.
- Compléter le suivi cartographique intégré et tester les limites de localisation Android en conditions réelles.
- Tester les notifications sur des comptes et appareils réels.
- Faire les essais Firebase/Cloudflare avec des comptes de test, puis seulement ensuite planifier le déploiement.

## Déploiement manuel (à effectuer après validation)

Depuis le dossier `security/msdn-project/member`, avec Node.js 22 et les dépendances installées :

```bash
npm ci
npm run build
npm run deploy
```

Puis depuis `security/msdn-project/founder` :

```bash
npm ci
npm run build
npm run deploy
```

Le déploiement n'a pas été lancé pendant cette préparation. Après déploiement, tester avec des comptes distincts acheteur, vendeur et livreur, puis vérifier le centre Fondateur. Utiliser d'abord des commandes de test et ne pas expérimenter sur une commande de production payée.
