# Rapport — intégration locale WhatsApp Cloud Meta

Date : 11 décembre 2026

## Périmètre

L’intégration officielle du webhook WhatsApp Cloud de Meta a été ajoutée localement au Worker Cloudflare `msdn-fondateur`. Aucun autre Worker n’a été modifié. Aucun secret n’a été créé ou affiché, et aucun déploiement ou appel réel à Meta n’a été effectué.

URL prête à configurer dans Meta for Developers :

`https://msdigitalnetwork.site/fondateur/whatsapp/webhook`

L’URL `https://msdn-fondateur.msdigitalnetwork.workers.dev/fondateur/whatsapp/webhook` peut servir pour un contrôle direct du Worker si nécessaire.

## Fichiers modifiés ou ajoutés

- `server/whatsapp-webhook.js` — nouveau handler GET/POST, validation du token de vérification, HMAC-SHA256 sur le corps brut, parsing des messages et statuts, déduplication D1, réponses françaises et envoi sortant Graph API.
- `src/worker.js` — import minimal et routage de `/fondateur/whatsapp/webhook` avant le routage général; le contexte Cloudflare `waitUntil` est conservé.
- `scripts/test-whatsapp-webhook.mjs` — tests locaux avec faux D1 et faux `fetch`; aucun réseau réel.
- `package.json` — ajout du test WhatsApp au début de `npm test`.
- `RAPPORT-INTEGRATION-WHATSAPP.md` — présent rapport.

`wrangler.toml` n’a pas été modifié. Le binding D1 existant `GROWTH_DB` est utilisé. La table `whatsapp_webhook_events` est créée de façon idempotente par le handler si elle n’existe pas; aucune table existante n’est supprimée ou modifiée.

## Comportement de sécurité

- GET exige `hub.mode=subscribe`, `hub.verify_token` correspondant à `WHATSAPP_VERIFY_TOKEN` et renvoie uniquement `hub.challenge`.
- POST lit le corps brut et exige `X-Hub-Signature-256` lorsque `WHATSAPP_APP_SECRET` est configuré.
- La comparaison du token et de la signature est résistante au timing dans la mesure des Web APIs disponibles.
- Les tokens ne sont ni placés dans le navigateur, ni dans les réponses, ni dans les logs, ni dans le code public.
- Les identifiants de messages Meta sont dédupliqués avec `INSERT OR IGNORE` dans D1.
- Les événements `statuses` sont acceptés et comptés, mais ne déclenchent aucune réponse.
- Les événements dont le `phone_number_id` ne correspond pas au numéro configuré sont ignorés.
- Les messages non textuels ne déclenchent pas de réponse automatique.
- Les erreurs de l’API sortante n’exposent pas le contenu du token ni le corps de la réponse Meta.

## Secrets Cloudflare à renseigner avant déploiement

Le secret existant suivant est conservé :

- `WHATSAPP_VERIFY_TOKEN` — déjà présent dans Cloudflare.

Les trois secrets suivants étaient absents lors de l’audit et doivent être renseignés avant une mise en production :

- `WHATSAPP_ACCESS_TOKEN`
- `WHATSAPP_APP_SECRET`
- `WHATSAPP_PHONE_NUMBER_ID`

Aucune tentative d’ajout ou de modification de ces secrets n’a été faite. Le Phone Number ID fourni pendant la préparation est `1412767301918839`, mais il doit être enregistré comme secret Cloudflare et non copié dans le code public.

## Configuration Meta à effectuer ultérieurement

Dans Meta for Developers, pour l’application **MS DIGITAL NETWORK ASSISTANT** :

1. Ouvrir la configuration WhatsApp et la section Webhooks.
2. Définir l’URL de rappel ci-dessus.
3. Saisir exactement la valeur de `WHATSAPP_VERIFY_TOKEN` dans le champ de vérification Meta.
4. Utiliser l’App Secret correspondant à `WHATSAPP_APP_SECRET`.
5. Vérifier/abonner le champ `messages`.
6. Vérifier que le numéro WhatsApp Business et le Phone Number ID correspondent aux secrets Cloudflare.
7. Après autorisation explicite, déployer ce Worker puis effectuer un test contrôlé depuis Meta.

## Résultats des validations locales

- `node scripts/test-whatsapp-webhook.mjs` : **OK** — GET de vérification, refus d’un mauvais token, HMAC valide/invalide, réponse française, absence de réponse aux statuts, appel Graph simulé et déduplication.
- `npm run build` : **OK** — pré-build Founder et vérification des imports locaux du Worker.
- `npm test` : **OK** — suite complète existante, incluant le nouveau test WhatsApp.
- `npx wrangler deploy --dry-run` : **OK** — bundle généré, 82 fichiers assets lus, 2961.07 KiB avant gzip / 590.11 KiB gzip; bindings existants détectés : `GROWTH_DB`, `MSDN_VCF_BUCKET`, `MEMBER`, `ASSETS`.

## Limites et état de production

L’intégration est prête à être revue et déployée, mais elle n’est **pas déclarée fonctionnelle en production** : aucun webhook réel Meta, aucune signature réelle, aucun message WhatsApp réel et aucun envoi réel vers Graph API n’ont été testés. Le déploiement reste volontairement en attente de l’autorisation explicite de l’utilisateur.
