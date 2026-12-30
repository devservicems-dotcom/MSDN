# MS Digital Shop — nouveautés de cette version

## À faire avant la mise en ligne
1. Déployer les règles de `firebase/database.rules.json` dans Firebase Realtime Database. Cette version ajoute les règles privées des codes, profils, commissions et demandes de retrait affilié.
2. Vérifier les variables secrètes déjà requises par le projet (dont `FIREBASE_SERVICE_ACCOUNT_JSON`, KomiPay/MoneyFusion et `GROQ_API_KEY` si l’assistant IA est activé). Ne pas inscrire de clés dans le code.
3. Construire et déployer l’application Shop sur Cloudflare avec la configuration existante (`--keep-vars`).
4. Tester avec deux comptes distincts : un vendeur qui active l’affiliation sur un produit et un affilié qui partage son lien, puis une vraie commande de test à faible montant si les moyens de paiement sont configurés.

## Ce qui a changé
- **Code entièrement au niveau strict** : tout le code de la boutique (paiements, commandes,
  e-mails, écrans vendeur et administrateur) passe désormais le contrôle qualité strict
  (`bun run lint` : 0 erreur). Les données Firebase sont vérifiées à la lecture : une fiche mal
  formée n'est plus affichée, mais elle n'est jamais effacée ni ne bloque les autres.
  **À retester après mise en ligne avec de vrais paiements** : carte KomiPay (3-D Secure),
  MyNITA / AmanaTa, MoneyFusion, puis expédition, réception et retrait.
- **Badge bleu** : l'activation passe maintenant par le serveur (`/api/public/shop-orders`, action
  `badge`). Avant, l'application écrivait directement dans `badges`, que les règles Firebase
  interdisent (`".write": "false"`), d'où le message « accès refusé ».
- **Page de présentation** : nouvelles photos, nouvelle mise en page, et seulement les 4 meilleurs
  produits (vendeur vérifié, photo, vraie promotion, puis les plus récents).
- **Suivi de livraison** : frise d'étapes dans « Mes achats » (paiement, préparation, expédition,
  acheminement, livraison, réception). Le vendeur fait avancer le suivi depuis ses commandes.
- **Réclamations** : l'acheteur ouvre une réclamation dans les 14 jours suivant le paiement ; le
  vendeur répond ; l'administrateur tranche dans Centre Fondateur → Gestion MS CHOP → Réclamations. Une réclamation
  ouverte suspend le paiement du vendeur.
- **Assistant IA (Groq GPT-OSS)** : bulle d'aide pour les comptes connectés et bouton « Rédiger avec
  l'IA » dans la fiche produit du vendeur.
- **Assistant dans chaque boutique** : sur la page d'une boutique, un assistant accueille le client et
  le conseille uniquement parmi les produits de cette boutique.
- **Création de produit par l'IA** : dans « Nouveau produit », le vendeur explique son produit avec ses
  mots ; l'IA remplit le titre, la description, le type, la catégorie et le prix. Le vendeur ajoute la
  photo et enregistre.

## Correctif boutique — activation et visibilité

- L’activation/désactivation d’une boutique passe désormais par l’API serveur authentifiée, qui vérifie le propriétaire et l’état du compte avant de modifier uniquement le statut.
- L’activation/masquage d’un produit passe par l’API produit déjà sécurisée, au lieu d’une écriture Firebase directe soumise à des règles plus strictes côté client.
- Les droits Firebase ne sont pas élargis et les commandes/historiques ne sont pas supprimés par ces actions.

## Marketplace multi-rôles et affiliation — 13 décembre 2026

- **Compte unique, plusieurs activités** : le même compte MSDN peut acheter, vendre et rejoindre le programme d’affiliation. Les fonctions vendeur et acheteur existantes sont conservées.
- **Livreurs** : le portail existant `/shop/livreur`, les profils, les zones, les tarifs, les devis et les missions restent en place. Cette évolution ne modifie pas le mode de règlement direct du tarif de livraison à réception, décrit dans le rapport principal.
- **Affiliation produit par produit** : le vendeur peut autoriser ou désactiver l’affiliation sur chaque produit et fixer une commission de 1 à 30 %. La commission est calculée côté serveur sur le montant net du produit après remise, uniquement lorsque le vendeur a activé cette option.
- **Attribution** : le lien contient `?ref=CODE`. Le code est conservé sur l’appareil pendant 30 jours. L’auto-parrainage est refusé ; le code affilié est validé côté serveur.
- **Commissions** : les commissions ne deviennent pas disponibles au simple paiement. Elles sont inscrites après confirmation du paiement et restent en attente jusqu’à la libération normale de la commande, selon les règles de séquestre existantes. Les écritures sont idempotentes.
- **Net vendeur** : la commission est déduite du solde vendeur libéré, sans ajouter de frais à l’acheteur. Le total brut de la commande reste visible et le portefeuille/export distinguent le net vendeur.
- **Espace affilié** : code et lien personnels, compteur indicatif des ouvertures (une fois par session navigateur), historique des commissions, états en attente/disponible et demande de retrait à partir de 2 000 FCFA. Les demandes sont enregistrées côté serveur et protégées contre les doubles réservations concurrentes.
- **Centre Fondateur → Gestion MS CHOP → Finances** : les retraits affiliés apparaissent avec le numéro et le moyen de réception ; le fondateur peut approuver, refuser ou marquer comme payé avec une référence obligatoire.
- **Sécurité** : les écritures de profils, codes et commissions passent par Firebase Admin côté serveur. Les utilisateurs ne peuvent lire que leurs propres données d’affiliation ; les index de codes ne sont pas lisibles publiquement. Les règles correspondantes sont ajoutées dans `firebase/database.rules.json`.

### Limites et vérifications

- Les versements affiliés ne sont pas déclenchés automatiquement par un opérateur Mobile Money : l’équipe valide la demande et marque le retrait payé après avoir réellement effectué le transfert.
- Le build complet et les tests Vitest nécessitent les dépendances du projet ; elles ne sont pas installées dans l’environnement de préparation. Le contrôle syntaxique, les contrôles JSON et les vérifications structurelles sont effectués sur cette archive.
- Aucun déploiement Cloudflare/Firebase ni aucun paiement réel n’a été exécuté depuis cette session. Le déploiement des règles Firebase est une étape obligatoire avant d’utiliser l’affiliation en production.



## Mise à jour du 13 décembre 2026 — Centralisation Fondateur & MSDN DELIVERY

- L'entrée Administration n'est plus affichée dans la navigation MS CHOP. L'écran complet de gestion de la boutique est accessible depuis Centre Fondateur → Gestion MS CHOP, avec contrôle d'accès sur le compte propriétaire MSDN.
- Le Centre Fondateur conserve son espace MSDN DELIVERY & SECURITY pour le contrôle des livreurs, missions, réclamations et preuves.
- Le portail livreur dispose désormais d'un Worker Cloudflare dédié (`msdn-delivery`) et d'une route publique `/livreur/`. Son endpoint `/fn/delivery` est relayé vers le Worker Membres qui conserve la logique d'identité et les contrôles serveur.
- MS CHOP et le portail livreur réutilisent le compte Firebase Auth du projet MS DIGITAL NETWORK. Aucun second compte boutique/livreur n'est nécessaire.
- Le centre de notifications MS CHOP écoute en temps réel les notifications de la boutique et les notifications globales du compte MSDN. Le portail livreur se rafraîchit immédiatement lorsqu'un nouvel événement de compte arrive, avec un polling de secours de 30 secondes.
- Le catalogue public des applications, les pages Aide, À propos et CGU ont été actualisés pour présenter MS CHOP, MSDN DELIVERY, l'affiliation, le compte partagé et les limites des notifications push.

**Limites de déploiement :** le Worker dédié doit être déployé dans Cloudflare et ses Service Bindings `SHOP` et `MEMBER` doivent être disponibles. Les notifications push hors application dépendent des autorisations navigateur/appareil et des clés VAPID configurées.
- **Inscription centralisée** : le bouton de création de compte depuis MS CHOP renvoie vers l’inscription officielle de l’Espace Membres, afin que le profil membre MSDN soit créé avec le compte Firebase. Les connexions existantes utilisent le même projet d’authentification.
- **Confidentialité et aide** : les pages publiques décrivent les données utiles aux commandes, aux livraisons, à l’affiliation, à la localisation autorisée et aux notifications partagées.


## Connecteur Claude MCP à autorisations granulaires — 13 décembre 2026

- **Droits séparés** : lecture/modification de la boutique, création/archivage, lecture/création/modification/retrait logique de produits, médias, données clients pseudonymisées, statistiques/conseils et demandes de retrait. Le vendeur coche les autorisations dans Centre vendeur → Connecter Claude.
- **Clé dédiée** : clé générée depuis la session vendeur, stockée sous forme de SHA-256 et révoquable. La génération d’une nouvelle clé remplace l’ancienne. Les anciennes clés sans liste de permissions sont refusées : générer une nouvelle clé après mise à jour.
- **Périmètre propriétaire** : les opérations sont limitées à la boutique, aux produits, aux commandes et aux données appartenant au vendeur de la clé. Les droits vendeur et l’état du compte sont relus côté serveur. Limite de 90 appels par minute et par vendeur.
- **Boutique et produits** : création boutique uniquement si l’accès VIP ou le paiement de création est reconnu par les droits MSDN; formulaire boutique complet; gestion des produits et de leurs options d’affiliation. La boutique est créée en brouillon.
- **Médias** : Claude peut importer et remplacer avatar, logo, bannière, vidéo boutique, photo/vidéo produit depuis une URL HTTPS publique vers le compte Cloudinary configuré dans Fondateur. Les clés Cloudinary restent côté serveur. Cloudinary doit être configuré et les liens source doivent être accessibles publiquement.
- **Actions sensibles** : archiver la boutique exige le nom exact et « ARCHIVER MA BOUTIQUE »; retirer un produit exige son titre exact et « RETIRER CE PRODUIT »; demander un retrait exige « DEMANDER LE RETRAIT ». Les produits et boutiques sont archivés/mis en pause plutôt que détruits afin de préserver les commandes et les historiques financiers.
- **Clients et conseils** : la liste des clients expose des références pseudonymisées, un courriel masqué et des indicateurs de commandes; aucune adresse, aucun téléphone ni message privé n’est remis à Claude. Les conseils s’appuient sur les vues, produits, stocks et commandes disponibles.
- **Retraits** : les moyens de retrait proviennent de la configuration Fondateur; le serveur vérifie l’état actif et le solde vendeur libéré. Claude peut seulement créer une demande en attente, jamais envoyer l’argent ou la marquer comme payée.
- **Trafic** : les vues boutique/produit sont comptabilisées une fois par session et par jour. Le stockage des identifiants de session est borné pour éviter une croissance excessive.

### Limites et contrôles à réaliser

- Le connecteur MCP donne à Claude uniquement les permissions cochées. Ne cochez pas les droits d’écriture ou de retrait si vous ne souhaitez pas déléguer ces actions. Les conseils générés restent indicatifs; Claude doit demander l’accord avant une modification ou une action sensible.
- L’import de média requiert un lien HTTPS public et une configuration Cloudinary valide dans Fondateur. Le connecteur n’invente pas une photo ni ne téléverse un fichier local directement : il importe une ressource déjà accessible par URL.
- Les données de clients sont volontairement limitées et pseudonymisées; aucun outil n’envoie de campagne ou de message aux clients.
- Le déploiement Cloudflare/Firebase et les tests en production restent à effectuer. Vérifier au minimum : clé lecture seule, refus d’un outil non autorisé, création boutique avec/sans paiement, média Cloudinary, retrait en attente et révocation de clé.


## Mise à jour ciblée — achat invité et connecteur Claude

- Achat sans création de compte pour les paniers composés exclusivement d’e-books, avec e-mail de réception obligatoire et session Firebase anonyme.
- Vérification côté serveur : les paniers mixtes et les achats non-e-books restent soumis à une connexion normale.
- Nouvelle autorisation MCP `store.delete` et nouvel outil `delete_store`, avec nom exact + phrase `SUPPRIMER MA BOUTIQUE`; commandes et historique financier conservés.
- Cases du connecteur Claude uniformisées avec le composant de checkbox commun de l’application.
- Guide de configuration Firebase et de reconnexion Claude : `docs/shop/ACHAT-INVITE-ET-CONNECTEUR-CLAUDE.md`.
