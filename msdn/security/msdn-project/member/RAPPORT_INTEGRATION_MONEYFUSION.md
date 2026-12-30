# Intégration MoneyFusion dans MSDN

## Périmètre livré

MoneyFusion est intégré dans le Worker existant `msdn-membres`, sans nouvelle application et sans remplacement de KomiPay. Le moyen `moneyfusion` est proposé seulement lorsque le secret serveur `MONEYFUSION_API_URL` est configuré. Cette URL n’est jamais envoyée au navigateur.

L’initiation utilise les champs documentés par MoneyFusion : `totalPrice`, `article`, `personal_Info`, `numeroSend`, `nomclient`, `return_url` et `webhook_url`. La réponse d’initiation doit contenir un succès, un token et une URL officielle `https://payin.moneyfusion.net/payment/...`. Toute URL d’un autre domaine est refusée.

La vérification serveur appelle exclusivement `GET https://pay.moneyfusion.net/paiementNotif/{token}`. Avant toute activation, MSDN vérifie le token, le montant attendu, `personal_Info.userId`, `personal_Info.orderId` et le statut officiel. Les statuts `paid`, `pending`, `failure` et `no paid` sont convertis vers les états internes sans considérer une simple redirection comme une preuve.

Le webhook `POST /fn/moneyfusion-webhook` retrouve les commandes par `tokenPay`, refait la vérification officielle et enregistre l’événement de façon idempotente. Il ne crédite jamais à lui seul : la route authentifiée `payment-status` conserve le verrou atomique et la logique de crédit existante. Les notifications répétées ne peuvent donc pas créer un double crédit.

Le cron historique KomiPay ignore maintenant les commandes MoneyFusion. Une commande MoneyFusion reste en attente tant que son statut officiel n’a pas été vérifié par le suivi utilisateur ou le webhook, au lieu d’être refusée par une règle KomiPay qui ne connaît pas ce fournisseur.

## Fichiers modifiés

- `server/_moneyfusion.js` : payload, URL officielle, décisions de statut, validation stricte et résumé sans données sensibles.
- `server/payment-initiate.js` : nouveau moyen `moneyfusion`, création sécurisée de commande et contrôle de l’URL de paiement.
- `server/payment-status.js` : vérification officielle, validation token/montant/utilisateur/commande et réutilisation des verrous idempotents.
- `server/moneyfusion-webhook.js` : réception POST, re-vérification et enregistrement idempotent.
- `server/payment-auto-verify.js` : exclusion des commandes MoneyFusion de la clôture KomiPay historique.
- `src/worker.js` : route `/fn/moneyfusion-webhook`.
- `public/utilisateur/app.js` : option MoneyFusion affichée uniquement si le backend la déclare active, ouverture de la page officielle dans un nouvel onglet et suivi local.
- `public/utilisateur/paiement.js` : libellés fournisseur, token, frais, moyen, statut officiel et whitelist de redirection MoneyFusion.
- `scripts/test-moneyfusion.mjs` et `package.json` : tests unitaires et inclusion dans la suite.
- `.env.example` dans `member` et `founder` : modèles documentaires sans valeurs secrètes pour les tests de configuration et les clés VAPID.
- `../scripts/test-all-pages-v76.mjs` et `scripts/test-komipay-hosted-gateway-routing.mjs` : contrôles rendus robustes aux dépendances tierces et aux versions de cache actuelles.

## Configuration nécessaire avant déploiement

Créer le secret Cloudflare suivant avec l’URL API affichée dans le tableau de bord MoneyFusion :

```text
MONEYFUSION_API_URL=<URL fournie par le tableau de bord MoneyFusion>
```

La valeur doit être enregistrée côté Worker, sans fichier `.env` publié et sans l’ajouter au frontend. Les secrets KomiPay, Firebase, la base Realtime Database, R2 et la configuration Wrangler existante doivent rester inchangés.

Aucun paiement réel n’a été lancé dans cette intégration. Le token de démonstration contrôlé précédemment répondait « paiement introuvable » et ne constitue pas une preuve de paiement.

## Vérifications effectuées

- `node --check` sur les modules serveur, le Worker et les pages JavaScript modifiées.
- `npm run build` : build et analyse des imports Worker réussis.
- Tests KomiPay de réponse, suivi et redirection : réussis.
- Tests MoneyFusion : payload officiel, URL officielle, token, montant, utilisateur, commande, statuts et résumé : réussis.
- `npm run test:ui-repair` : contrôles visuels et régressions V66 à V75 réussis ; le contrôle V76 complet passe avec 12 pages, 45 feuilles CSS et 385 fichiers JavaScript vérifiés.
- Suite complète `npm test` : tous les contrôles applicatifs ont progressé jusqu’au test de routage KomiPay ; ce test obsolète a été corrigé pour vérifier une version de cache actuelle, puis tous les tests de reprise et le build final ont réussi.

## Limite opérationnelle

La création d’une commande MoneyFusion ne peut être testée réellement tant que `MONEYFUSION_API_URL` n’est pas enregistrée. Après ajout du secret, un test réel nécessite une autorisation séparée et explicite ; aucune transaction ne doit être lancée sur la seule base de cette intégration de code.

## Sources officielles

[1]: https://docs.moneyfusion.net/fr "Documentation officielle MoneyFusion"
[2]: https://docs.moneyfusion.net/fr/webapi "Documentation officielle MoneyFusion Web API"
[3]: https://pay.moneyfusion.net/paiementNotif/ "Endpoint officiel de vérification MoneyFusion"
