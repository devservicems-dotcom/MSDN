# MSDN — prise en charge des parcours carte KomiPay

## Changements
- Détection du protocole `protocol3ds` lorsqu'il est fourni sous forme de texte ou de nombre (v1/v2).
- Détection de plusieurs noms de champs d'URL d'authentification, puis validation stricte : HTTPS uniquement et domaine `komipay.com` ou sous-domaine.
- Réponse utilisateur différenciée pour 3-D Secure v1, 3-D Secure v2, paiement direct sans 3-D Secure et état d'échec.
- Pour une carte sans URL de redirection, MSDN lance immédiatement une vérification serveur du statut KomiPay.
- Suppression d'une double navigation vers le portail 3-D Secure.
- Le Pass reste activé uniquement après confirmation transactionnelle explicite `Success` par le serveur KomiPay. Un état `ATTENTE`, une réponse ambiguë ou une erreur réseau ne l'active pas.

## Tests exécutés
- `node --check server/_komipay-response.js` : OK
- `node --check server/payment-initiate.js` : OK
- `node --check server/payment-status.js` : OK
- `node --check public/utilisateur/app.js` : OK
- `node scripts/test-komipay-response.mjs` : OK (3DS v1, 3DS v2, succès direct sans 3DS, attente et sécurité de redirection)

## Non exécuté
Aucun paiement réel n'a été effectué et aucun déploiement Cloudflare n'a été lancé. La suite complète `npm test` et le build nécessitent l'installation des dépendances du projet, absentes dans l'environnement de vérification.
