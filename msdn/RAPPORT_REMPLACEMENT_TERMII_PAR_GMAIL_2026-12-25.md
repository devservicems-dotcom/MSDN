# Rapport — Remplacement de Termii par Gmail pour MSDN DELIVERY

Date : 25 décembre 2026

## Modifications réalisées

- Suppression de l'envoi OTP Termii et des variables `TERMII_API_KEY`, `TERMII_SENDER_ID` et `DELIVERY_OTP_CHANNEL` dans le code actif.
- Réutilisation de `server/_gmail-sender.js` et du Gmail OAuth déjà connecté au Worker Membres ; aucun second OAuth ni nouveau fournisseur n'a été ajouté.
- Le code est envoyé uniquement à l'adresse du jeton Firebase authentifié (`email_verified === true`). L'adresse n'est jamais prise depuis le formulaire du navigateur.
- L'interface livreur demande désormais un code reçu par e-mail ; le champ téléphone reste présent comme information de contact, sans prétendre vérifier le numéro.
- La candidature est bloquée jusqu'à ce que le code Gmail confirme exactement l'adresse e-mail courante du compte Firebase.

## Sécurité du code

- Code aléatoire de six chiffres.
- Expiration après 10 minutes.
- Un envoi par minute, avec réservation atomique côté Firebase pour limiter les demandes concurrentes.
- Cinq tentatives de validation maximum.
- Stockage du hash SHA-256 avec sel aléatoire ; le code en clair n'est pas stocké dans Firebase, retourné par l'API ou écrit dans les journaux.
- Consommation atomique du défi après validation pour empêcher sa réutilisation.
- Les erreurs Gmail (non connecté, réautorisation nécessaire, quota atteint) sont remontées sans faux succès.

## Fichiers modifiés

- `security/msdn-project/member/server/delivery.js`
- `security/msdn-project/member/public/utilisateur/delivery-ui.js`
- `security/msdn-project/member/scripts/test-public-courier-profile-reviews-email.mjs`
- `rapports/RAPPORT_COMPLEMENT_PROFILS_LIVREURS_REPUTATION_2026-12-25.md`
- `rapports/RAPPORT_CORRECTIONS_MSDN_2026-12-25.md`

## Tests exécutés

- `node --check` sur `delivery.js` : réussi.
- `node --check` sur `delivery-ui.js` : réussi.
- `test-public-courier-profile-reviews-email.mjs` : réussi.
- `test-delivery-server-security.mjs` : réussi.
- `test-delivery-logic.mjs` : réussi.

## À faire avant mise en production

Le code source est corrigé, mais aucun déploiement Cloudflare ni envoi réel depuis le compte Gmail n'a été effectué dans cette session. Vérifier que les variables Gmail OAuth déjà utilisées par le Worker Membres sont présentes et valides, déployer le Worker, puis effectuer un essai réel de réception. Aucune variable Termii n'est désormais nécessaire pour MSDN DELIVERY.
