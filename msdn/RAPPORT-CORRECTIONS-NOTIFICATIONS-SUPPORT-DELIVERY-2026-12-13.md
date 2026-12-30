# Rapport de correction — notifications, support et livraison

Date : 13 décembre 2026

## Corrections intégrées

- Trois canaux de notifications indépendants : **MSDN Membres**, **MS CHOP** et **MSDN DELIVERY**. Les données, abonnements push et annonces publiques sont séparés par application.
- Les alertes de livraison sont enregistrées uniquement sous `msdn/v3/delivery/...`. Le clic d’une alerte Delivery reste sur `/livreur/` ; une URL Shop ou Membres est remplacée par la page livreur par défaut.
- Le Centre Fondateur permet de sélectionner explicitement l’application destinataire. L’envoi programmé accepte jusqu’à dix dates/heures et la rédaction IA prépare un titre/message à relire avant programmation.
- Les pages Membres, MS CHOP et Delivery proposent une activation des notifications sur l’appareil. Dans MS CHOP, le bouton reste également disponible lorsque le navigateur a déjà accordé la permission, afin de réenregistrer/vérifier l’abonnement.
- Les notifications Membres s’ouvrent sur la rubrique Notifications par défaut ; les liens Shop sont restreints à `/shop/`, les liens Delivery à `/livreur/`. Les compteurs non lus sont rattachés à leur rubrique précise dans Fondateur (notifications, messagerie, livraisons en attente/litiges).
- Le Centre Support affiche les demandes individuelles, avatars et identité du répondant, permet à un membre d’équipe autorisé de prendre en charge une demande et de répondre. La fermeture retire le fil actif pour le membre et le support. L’expiration automatique intervient après 48 h d’inactivité.
- Le nettoyage des reçus est présenté comme une suppression de la liste Fondateur ; l’historique comptable demeure conservé.
- La suppression définitive d’un compte reste réservée au Fondateur principal, demande une réauthentification par mot de passe et une confirmation `SUPPRIMER`, puis efface l’identité Firebase Auth et les chemins Realtime liés, y compris les références structurées dans les tableaux.
- Les libellés techniques de configuration repérés dans les interfaces ont été remplacés par des messages utilisateur en français. Les versions d’assets Membres et Fondateur ont été mises à jour pour éviter de réutiliser les anciens fichiers mis en cache.
- Le Worker `msdn-delivery` reste séparé et conserve ses liaisons `SHOP` et `MEMBER`.

## Limites connues

- Les changements ne sont pas déployés automatiquement. Les Workers Cloudflare et les règles Firebase doivent être publiés sur le compte du propriétaire.
- Le message « Compte livreur invalide » n’existe pas dans les sources de cette archive. Il semble provenir d’une ancienne version déployée ou d’un cache PWA/Worker ; la rubrique Fondateur affiche désormais une consigne claire si le serveur retourne encore cet ancien message. Après déploiement, mettre à jour les Workers Membres, Delivery, Shop et Fondateur, puis vider le cache du navigateur/PWA.
- Le build Vite/TypeScript complet de MS CHOP n’a pas été exécuté ici car les dépendances du projet ne sont pas installées dans cet environnement. Les tests Node ciblés, contrôles syntaxiques disponibles et validations de configuration sont listés séparément.
- La suppression de compte efface les données Auth et Realtime identifiées par UID/référence ; elle ne supprime pas automatiquement les fichiers binaires chez Cloudinary ou un autre fournisseur externe. Les reçus ne sont pas détruits dans la comptabilité : ils sont retirés de la liste active afin de préserver la traçabilité.
- Aucun envoi push, transaction ou authentification en production n’a été effectué dans cet environnement.

## Déploiement

Depuis la racine du projet, utiliser `DEPLOIEMENT_WRANGLER.sh`. Ce script inclut le Worker `msdn-delivery` à la fin. Vérifier ensuite les bindings du Worker Delivery (`SHOP` vers `ms-chop`, `MEMBER` vers `msdn-membres`) et les trois paires/paramètres Web Push avec le diagnostic du Centre Fondateur. Le Cron Fondateur doit rester actif pour les notifications programmées.
