# MSDN — Mise à jour Centralisation Fondateur & Delivery

Date : 13 décembre 2026

## Changements intégrés

### 1. Administration de MS CHOP centralisée
- Retrait de l'entrée « Administration » du menu de la boutique.
- Les anciens liens d'administration hors contexte Fondateur affichent désormais un renvoi vers `/fondateur/`.
- Ajout dans le Centre Fondateur d'une rubrique propriétaire `Gestion MS CHOP` qui embarque l'interface de gestion existante. Elle donne accès aux outils déjà présents : boutiques, produits, commandes, réclamations, paiements, support, finances et affiliation.
- Le contrôle d'identité `ADMIN_UID` reste appliqué dans l'application de gestion, et le lien Fondateur est protégé par la permission propriétaire.

### 2. Worker livreur isolé
- Ajout de `security/msdn-project/delivery/` avec le Worker `msdn-delivery`.
- Routes prévues : `/livreur*` pour le portail et `/fn/delivery*` pour le relais API.
- Le portail réutilise l'interface livreur déjà intégrée à MS CHOP. Le Worker Membres reste la source d'autorité pour la validation des comptes, missions, tarifs, preuves et opérations.
- Le Worker dédié utilise deux Service Bindings : `SHOP` → `ms-chop`, `MEMBER` → `msdn-membres`.

### 3. Compte unique MSDN
- L'application Shop utilise déjà le même projet Firebase Auth que MS DIGITAL NETWORK. La mise à jour conserve cette configuration et n'ajoute aucun système de compte parallèle.
- Le même compte est utilisé pour se connecter dans MS CHOP et l'espace livreur. L'accès de direction reste réservé au compte propriétaire autorisé.

### 4. Notifications
- MS CHOP écoute maintenant les notifications locales de la boutique et la branche globale `msdn/v3/notifications/{uid}` en temps réel.
- L'écran Notifications regroupe les deux flux. Les notifications globales sont présentées en lecture seule, car les règles Firebase actuelles réservent leur écriture au système MSDN.
- Le portail livreur écoute la branche globale et déclenche un rafraîchissement lorsqu'une nouvelle notification arrive ; un rafraîchissement périodique de 30 secondes reste en secours.
- Les notifications push système hors application restent dépendantes des autorisations navigateur/appareil, du service worker et de la configuration VAPID existante.

### 5. Informations et découverte
- Mise à jour des CGU, de la politique de confidentialité, de l’aide, des mentions légales et de la page À propos (avec rappel que les textes doivent être vérifiés juridiquement). La politique détaille maintenant les données de compte partagé, de commandes, de livraisons, de localisation autorisée, d’affiliation et de notifications.
- Ajout de MSDN DELIVERY au catalogue public des applications et à l’écosystème de la page d’accueil.
- Inscription redirigée vers l’espace Membres officiel pour garantir la création du profil central MSDN ; MS CHOP ne crée plus de compte partiel depuis son écran d’inscription.
- En-têtes de sécurité Shop : intégration iframe limitée à la même origine, permissions de localisation soumises au navigateur.
- Notes de version ajoutées à MS CHOP et au Centre Fondateur.

## Déploiement nécessaire

1. Depuis `security/msdn-project/delivery/`, exécuter `npx wrangler deploy`.
2. Vérifier les bindings Cloudflare `SHOP` et `MEMBER` sur `msdn-delivery`.
3. Vérifier que les routes `msdigitalnetwork.site/livreur*` et `msdigitalnetwork.site/fn/delivery*` sont attribuées au Worker `msdn-delivery`. Ces routes doivent être plus spécifiques que la route générale du Worker Membres.
4. Déployer les applications Shop, Fondateur et Membres selon leurs procédures déjà présentes.
5. Tester avec au moins deux comptes de test : un compte acheteur/vendeur, un compte livreur et le propriétaire Fondateur.
6. Tester commandes, commissions, retraits, notifications, droits d'accès, et les flux KomiPay/MoneyFusion en environnement contrôlé avant ouverture réelle.

## Vérifications et limites

Vérifications exécutées sur cette archive : test de partage des notifications/Web Push existant réussi ; analyse syntaxique TypeScript des neuf modules Shop modifiés sans erreur ; validation de tous les JSON et fichiers `wrangler.toml` ; lecture structurelle des sept pages HTML d’information/catalogue ; contrôle que les quatre paramètres Firebase principaux correspondent entre Membres et Shop ; tests simulés des routes `/livreur/` et `/fn/delivery` du Worker dédié ; contrôles `node --check` et `bash -n` réussis. Les fichiers `.env.example` ajoutés ne contiennent aucun secret et documentent uniquement les variables VAPID attendues.

Limites : aucun déploiement Cloudflare ou Firebase n'a été lancé depuis cet environnement. Les dépendances `node_modules` du projet Shop ne sont pas installées ; le build complet, l’analyse TypeScript sémantique, les tests Vitest complets et les essais réels KomiPay/MoneyFusion n’ont donc pas été exécutés. Il n'est pas possible d'affirmer que les routes distantes, les secrets, les paiements externes, les clés push ou toutes les intégrations de production fonctionnent déjà. Le déploiement puis les essais avec des comptes de test restent obligatoires.
