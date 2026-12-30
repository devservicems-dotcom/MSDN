# Ajout — Profils Realtime Database dans MS Fondateur

Date : 15 décembre 2026

## Nouvelle page

Menu : **GOUVERNANCE → Profils Realtime Database**.

La page est réservée au Fondateur principal dans l’interface et dans le Worker. Elle inspecte les deux chemins utilisés pour les profils MSDN :
- `msdn/v3/users` (schéma courant)
- `users` (schéma historique)

Les entrées sont présentées par pages de 100 avec pagination par clé Firebase. Les deux sources sont séparées pour rendre visibles les profils historiques ; un même UID peut donc apparaître dans les deux onglets. La suppression depuis l’un ou l’autre onglet retire les données liées à l’UID dans les deux schémas.

## Suppression

- Vérification du rôle Fondateur principal et de l’UID fixe du Fondateur.
- Session récente de moins de 5 minutes.
- Code Google Authenticator (TOTP à 6 chiffres).
- Code personnel Fondateur dont seule l’empreinte SHA-256 est stockée dans les secrets Cloudflare.
- Double confirmation : saisir `SUPPRIMER` et recopier l’UID exact.
- Cinq tentatives maximum sur 15 minutes et protection contre le rejeu du code TOTP.
- Blocage en cas de solde non nul, retrait en cours, commande non terminée, mission active ou réclamation ouverte.
- Désactivation du compte cible et révocation des jetons avant nettoyage Realtime ; suppression Auth en dernier. Les profils qui n’ont pas d’utilisateur Auth associé peuvent tout de même être nettoyés dans Realtime.
- Journal d’audit de début et de fin avec identifiant pseudonymisé.

## Configuration à effectuer avant usage

Définir sur le Worker Fondateur :
- `FOUNDER_TOTP_SECRET` : secret Base32 associé au Google Authenticator du Fondateur.
- `FOUNDER_DELETE_CODE_HASH` : SHA-256 hex du code personnel fondateur (16 caractères ou plus).

Le guide détaillé est dans `docs/MSDN_REALTIME_MEMBERS_DIRECTORY.md`.

## Limites

Cette page liste les profils des deux nœuds `users` et `msdn/v3/users`, pas chaque UID mentionné dans tous les autres nœuds arbitraires de la base. La purge suit les références UID reconnues par le nettoyeur existant. Cette action agit sur Realtime Database et Firebase Authentication ; elle ne supprime pas à elle seule les médias Cloudinary ou d’autres stockages externes. Le déploiement Cloudflare et les tests sur une vraie base Firebase n’ont pas été effectués depuis cet environnement.

## Tests locaux

- `node scripts/test-realtime-members-control.mjs` — réussi.
- `node scripts/test-account-deletion-guard.mjs` — réussi après actualisation de l’assertion du nouvel ordre de suppression.
- `node --check server/founder/msdn-operations.mjs` — réussi.
- `node --check public/fondateur/assets/js/app.js` — réussi.
