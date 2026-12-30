# Rapport — Refonte du suivi de paiement MSDN / MS CHOP

Date : 18 décembre 2026

## Corrections apportées

### Espace membre MSDN
- Correction de la cause principale du suivi sans bouton : l'application enregistrait les commandes sous `msdn_komipay_flow_*` et `msdn_komipay_payment_*`, alors que la page de suivi ne lisait que `msdn_payment_flow_*` et `msdn_payment_*`.
- La page de suivi lit maintenant les clés réellement utilisées par l'application et conserve une compatibilité avec les anciennes clés.
- Ajout du bouton de reprise vers le lien HTTPS MoneyFusion ou le lien KomiPay / 3-D Secure fourni par le serveur.
- Ajout du bouton « Actualiser le statut du paiement ».
- Ajout d'un compte à rebours de 30 minutes, d'une vérification automatique toutes les 15 secondes et d'une vérification au retour sur l'onglet.
- Affichage de la référence MSDN et, lorsqu'elle est fournie, de la référence de transaction du prestataire.
- Les données locales ne masquent plus une commande uniquement parce qu'une échéance locale est dépassée : la page demande au serveur de vérifier le statut.
- L'application membre enregistre les horodatages de commande renvoyés par le serveur et aligne ses délais d'affichage et de vérification sur 30 minutes.

### Vérification et expiration côté serveur
- Une commande non transmise au prestataire est expirée après 30 minutes.
- Si la commande a bien été transmise, le serveur effectue une vérification finale auprès du prestataire : une confirmation authentique peut encore être traitée, tandis qu'un statut toujours en attente à l'issue du délai devient expiré.
- Aucun Pass, crédit ou achat n'est activé sur la seule base d'un clic ou d'une redirection.
- Les références de transaction et les URL de paiement proviennent toujours des réponses des prestataires ; aucun lien OTP n'est fabriqué.

### MS CHOP
- Harmonisation du délai serveur de paiement : 30 minutes au lieu de 15.
- Ajout d'un compte à rebours dans le portail MoneyFusion hébergé.
- Ajout des marques visuelles Airtel, MTN, MoMo et USDT pour le portail MoneyFusion, et Visa / Mastercard pour le parcours carte KomiPay.
- Vérification automatique du statut toutes les 15 secondes dans le portail hébergé.
- Le parcours KomiPay 3-D Secure conserve l'ouverture de la page OTP dans le cadre bancaire ou dans le navigateur, avec vérification automatique et affichage des références.
- Une session échue arrête la reprise du lien et affiche l'état retourné par le serveur.

## Contrôles effectués

Réussis :
- `node --check` sur les fichiers JavaScript modifiés.
- `test-payment-resume-30m-ui.mjs`.
- `test-payment-follow-page.mjs`.
- `test-payment-expiry-30m.mjs`.
- `test-reopen-auto-refused-payment.mjs`.
- `test-komipay-bank-otp-redirect.mjs`.
- `test-komipay-b2c-card-integration-v89.mjs`.
- `test-komipay-b2c-card-response.mjs`.
- `test-payment-hardening-2026-12.mjs`.
- `test-payment-redirect-no-navigation.mjs`.
- `test-komipay-hosted-gateway-routing.mjs`.
- Transpilation syntaxique TypeScript/TSX des composants et modules MS CHOP modifiés.

Limites des tests :
- Le projet fourni ne contient pas `node_modules`. Le build complet MS CHOP / TypeScript et les tests Vitest complets n'ont donc pas pu être exécutés dans cet environnement.
- Aucun paiement réel MoneyFusion ou KomiPay, aucune banque OTP et aucun webhook externe n'ont été testés en production.
- Le parcours OTP ne peut fonctionner que si KomiPay renvoie une URL 3-D Secure valide et autorisée ; le code ne peut pas créer une URL bancaire manquante.
- Le projet n'a pas été déployé sur Cloudflare. Les secrets, identifiants prestataires et réglages de production doivent rester configurés dans l'environnement Cloudflare.

## Fichiers principaux modifiés

- `security/msdn-project/member/public/utilisateur/paiement.js`
- `security/msdn-project/member/public/utilisateur/paiement.html`
- `security/msdn-project/member/public/utilisateur/app.js`
- `security/msdn-project/member/public/utilisateur/index.html`
- `security/msdn-project/member/server/payment-initiate.js`
- `security/msdn-project/member/server/payment-status.js`
- `security/msdn-project/member/server/payment-auto-verify.js`
- `shop/MS_DIGITAL_SHOP/src/components/shop/HostedCheckout.tsx`
- `shop/MS_DIGITAL_SHOP/src/components/shop/PaymentModal3DS.tsx`
- `shop/MS_DIGITAL_SHOP/src/lib/payment-logic.ts`
- `shop/MS_DIGITAL_SHOP/src/lib/payment-settlement.ts`
- `shop/MS_DIGITAL_SHOP/src/lib/shop-payments.server.ts`

## Correctif complémentaire — page Abonnement (capture 22:37)
- Les cartes STARTER et VIP affichent maintenant une rangée compacte des marques de paiement prises en charge visuellement : Airtel, MTN, MoMo, USDT, Visa et Mastercard.
- Le sélecteur ouvert par « Choisir un moyen de paiement » présente les quatre marques Mobile Money / USDT sous MoneyFusion et Visa / Mastercard sous KomiPay, sans créer de nouveaux prestataires ni modifier les appels API.
- Lorsqu'un paiement d'un Pass est déjà en attente, le bouton désactivé est remplacé par « Reprendre / suivre mon paiement », relié à la référence de la commande existante.
- Les logos sont indicatifs des options affichées par les portails. Le choix réel et la disponibilité sont déterminés par MoneyFusion ou KomiPay.
- `node --check` et les tests UI de reprise, page de suivi, expiration 30 min et redirection contrôlée sont réussis.
