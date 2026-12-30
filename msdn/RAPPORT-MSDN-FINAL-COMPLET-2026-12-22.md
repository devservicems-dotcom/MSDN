# MS DIGITAL NETWORK — Rapport de reprise et de finalisation

Date : 22 décembre 2026
Base : `MSDN-ULTIME-2026-12-22.zip` + cahier des charges PDF (7 pages).

## 1. Éléments ajoutés dans cette reprise

### Liens courts MS CHOP
- Résolution serveur `GET/HEAD /s/<slug>` pour les boutiques publiées.
- Résolution serveur `GET/HEAD /s/p_<productId>` pour les produits publiés.
- Redirection vers les vues MS CHOP existantes (`?boutique=` / `?produit=`).
- Les destinations sont construites sur l'origine de la requête, pas depuis une URL fournie par l'utilisateur.
- Les boutiques/produits inactifs, suspendus ou non publiés ne sont pas redirigés.
- Le partage/QR des produits et boutiques utilise ces liens courts. Le QR PNG est généré localement avec l'encodeur déjà intégré.

### Commande WhatsApp
- Bouton « Commander via WhatsApp » par boutique dans le panier.
- Le lien utilise le numéro WhatsApp/téléphone déclaré par le vendeur et préremplit le récapitulatif de commande.
- Le bouton n'apparaît pas si aucun numéro exploitable n'est défini.

### Pixels Meta et TikTok
- Champs vendeurs dédiés aux identifiants Meta Pixel et TikTok Pixel.
- Validation stricte des identifiants numériques ; aucun code JavaScript libre fourni par le vendeur n'est exécuté.
- Aucun pixel n'est chargé avant le consentement explicite du visiteur ; le choix accepter/refuser est mémorisé localement.

### Relance de panier abandonné
- Case d'opt-in explicite dans le panier : un seul rappel après 30 minutes d'inactivité.
- L'API exige une session Firebase authentifiée ; le serveur ne conserve que l'identifiant produit et la quantité, pas les données de carte.
- Le Worker Membres traite les rappels par Cron toutes les 5 minutes.
- Le serveur vérifie l'identité e-mail, l'état des produits et les commandes payées avant l'envoi.
- Le rappel est annulé lorsque le panier est vidé, si le compte change, si les produits ne sont plus disponibles ou si les mêmes produits ont été achetés.
- Envoi via le connecteur Gmail déjà présent ; au plus trois tentatives en cas d'erreur technique.

### Continuité du projet
- MS Live reste affiché comme « Bientôt disponible » ; aucun paiement pour des lives ou streaming non livré n'est activé.
- Les contrôles de navigation et les messages existants restent en place.
- Un test statique existant a été ajusté pour vérifier l'autorisation gratuite de MSDN Delivery sans dépendre de l'ordre exact des éléments d'un tableau.

## 2. Vérifications exécutées

Réussies :
- `node --check` sur le Worker Membres et les deux nouveaux handlers serveur.
- Test ciblé des liens courts, du Cron et du consentement de rappel panier.
- Test ciblé du partage, des pixels soumis au consentement, du bouton WhatsApp et de l'API de rappel panier.
- Transpilation syntaxique TypeScript/TSX de 9 fichiers modifiés avec le compilateur TypeScript global.
- Contrôle des fichiers et intégrité de l'archive ZIP avant livraison.

Limites de test :
- La suite globale du Worker Membres démarre et ses premiers tests statiques passent, puis s'arrête au test `health-auth` parce que le paquet `firebase-admin` n'est pas installé dans cet environnement (`ERR_MODULE_NOT_FOUND`).
- Les dépendances du projet Shop ne sont pas installées dans cette copie (`node_modules` absent) ; le build Vite/TanStack et le typage complet ne peuvent donc pas être certifiés ici.
- Les tests ciblés sont des contrôles de code ; ils ne remplacent pas un essai en production avec Firebase, Gmail, Cloudflare et les fournisseurs de paiement.

## 3. Points du PDF qui ne peuvent pas être déclarés terminés

Les éléments ci-dessous ne sont volontairement pas simulés :

1. **Filigrane PDF nominatif** (`acheté par [Nom] — [Email] — commande #[ID]`) sur tout document PDF d'un vendeur. Le projet contient un générateur PDF pour ses propres documents, mais pas de moteur de modification fiable de PDF arbitraires déposés par les vendeurs. Il faut intégrer et tester une bibliothèque PDF compatible Workers, puis protéger les téléchargements sans casser les formats non PDF.
2. **Billetterie événementielle** avec billet individuel et QR de contrôle à usage unique. Les tickets actuels du projet sont des tickets de support, pas une billetterie d'événement ; les confondre serait dangereux pour l'accès aux événements.
3. **MS Live** : diffusion temps réel, co-animation, portefeuille de jetons, cadeaux, tickets de live privé, paiements créateurs et classement/récompenses. L'interface reste en pré-lancement « Bientôt disponible », comme demandé.
4. **Retraits multi-pays** : le PDF propose un tableau régional indicatif, mais l'activation réelle des moyens, seuils et délais dépend des contrats, comptes et API opérateurs. Les règles serveur actuellement trouvées restent : Membres minimum 3 000 FCFA ; vendeurs MS CHOP minimum 2 000 FCFA. Les seuils proposés du PDF ne sont pas appliqués automatiquement.
5. **Preuves sociales** : les 3 à 5 témoignages et captures de paiements doivent provenir de vrais membres/vendeurs et de vrais reçus anonymisés. Aucun témoignage ni paiement fictif n'a été ajouté.
6. **Validation de production** : paiements réels (KomiPay/MyNITA/AmanaTa et autres), remboursements, transferts de retraits, variables/secrets Cloudflare, Gmail OAuth, règles Firebase et sauvegardes doivent être testés dans les comptes de production. Aucun déploiement n'a été lancé depuis cet environnement.

## 4. Déploiement nécessaire

1. Déployer **MS Digital Shop** depuis `shop/MS_DIGITAL_SHOP` avec ses dépendances verrouillées (`npm ci`), puis son build et `wrangler deploy`. Son domaine configuré reste `msdigitalnetwork.site/shop*`.
2. Déployer **Worker Membres** depuis `security/msdn-project/member`, après installation de ses dépendances verrouillées, pour publier la route `/s/*` et le traitement Cron des rappels.
3. Vérifier que les variables/secrets déjà utilisés par le Worker Membres sont toujours configurés : `FIREBASE_SERVICE_ACCOUNT_JSON`, `FIREBASE_DATABASE_URL`, ainsi que la configuration OAuth/Gmail déjà employée par l'envoi officiel. Ne pas copier de secret dans les fichiers source ou dans le ZIP.
4. Dans MS CHOP, créer un produit et une boutique de test publiés, générer leurs liens/QR, effectuer un test WhatsApp, puis faire un opt-in avec un compte e-mail vérifié et confirmer qu'un rappel n'est envoyé qu'après le délai prévu.
5. Tester chaque moyen de paiement réel et les retraits dans les comptes marchands concernés avant d'annoncer leur disponibilité.

## 5. Transparence

Cette archive comprend les modifications source listées plus haut. Elle n'est pas une certification de production et ne garantit pas que les opérateurs de paiement, les e-mails, les pixels ou les retraits fonctionneront tant que les déploiements, secrets et essais réels n'auront pas été effectués.
