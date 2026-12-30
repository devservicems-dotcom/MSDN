# MSDN MAIL CENTER — architecture, configuration et déploiement

## État et architecture

Le ZIP source contenait déjà un Mail Center intégré au tableau de bord Fondateur. Il ne remplace pas la réception du support MSDN et n’envoie pas via l’application Gmail : le tableau de bord appelle le Worker Fondateur, qui utilise l’API Gmail côté serveur.

- Interface responsive dans `public/fondateur/assets/js/mail-center.js`, chargée depuis le tableau de bord Fondateur. Elle permet connexion, composition, confirmation obligatoire, historique et lecture/réponse facultative.
- Worker Fondateur (`msdn-fondateur`) vérifie l’identité Firebase et réserve ces opérations à l’UID Fondateur codé dans le projet. Il appelle Gmail et ajoute la signature professionnelle MSDN.
- Worker Membres (`msdn-membres`) démarre le flux Google OAuth et reçoit le callback. Il valide le `state` signé, le nonce à usage unique, l’identité Google et l’adresse officielle configurée dans le code.
- Le refresh token est chiffré AES-256-GCM avant enregistrement dans Firebase Realtime Database. Le Worker Fondateur le déchiffre uniquement côté serveur pour renouveler l’accès Gmail.
- L’envoi passe par `gmail.send`. Le scope de lecture Gmail `gmail.readonly` n’est demandé que si le Fondateur active la lecture de boîte. Les messages envoyés et leur historique sont stockés dans Firebase.
- Les notifications, courriels transactionnels MSDN et réception des demandes de support suivent leurs routes existantes; le Mail Center ne remplace pas ces fonctions.

Les améliorations présentes dans cette version ajoutent un identifiant RFC `Message-ID` aux nouveaux messages pour faciliter les réponses dans le même fil, empêchent une seconde tentative directe lorsque Gmail n’a pas confirmé le résultat, et offrent une déconnexion qui révoque le jeton chez Google avant de retirer le jeton local chiffré. Les anciens messages sans `Message-ID` enregistré ne peuvent pas être rattachés de façon fiable à leur fil; l’interface doit alors inviter à écrire un nouvel e-mail ou répondre depuis la boîte reçue.

## Secrets et variables Cloudflare

Les noms suivants ont été trouvés dans la liste des secrets de `msdn-membres` et `msdn-fondateur` lors de la préparation de cette archive. La liste ne permet pas de lire ni de confirmer la validité des valeurs. **Ne place jamais une vraie valeur dans un `.env.example`, le ZIP ou Git.**

Les deux Workers doivent utiliser la même paire Google OAuth et la même clé de chiffrement :

- `GOOGLE_OAUTH_CLIENT_ID`
- `GOOGLE_OAUTH_CLIENT_SECRET`
- `GMAIL_TOKEN_ENCRYPTION_KEY` — 32 octets, soit 64 caractères hexadécimaux ou une chaîne Base64 de 32 octets; la valeur doit être identique sur les deux Workers.

Le Worker Membres doit aussi avoir une configuration valide de l’instance Firebase commune :

- `FIREBASE_SERVICE_ACCOUNT_JSON`
- `FIREBASE_DATABASE_URL`

Ces deux secrets sont également référencés par le Worker Fondateur dans son code d’accès Firebase; vérifier leur présence/cohérence sur ce Worker. La connexion Gmail est réservée à l’adresse officielle définie dans `member/server/gmail-oauth.js` : `msdigitalnetworkofficiel@gmail.com`. Vérifier qu’il s’agit bien du compte Google que le propriétaire autorise.

Pour vérifier seulement les noms configurés, depuis n’importe lequel des deux dossiers Worker :

```bash
npx wrangler secret list --name msdn-membres
npx wrangler secret list --name msdn-fondateur
```

Si un secret manque ou doit être renouvelé, `wrangler secret put` demande sa valeur de manière interactive. Exemple — la clé générée doit être saisie exactement identique sur les deux Workers :

```bash
openssl rand -hex 32
npx wrangler secret put GOOGLE_OAUTH_CLIENT_ID --name msdn-membres
npx wrangler secret put GOOGLE_OAUTH_CLIENT_SECRET --name msdn-membres
npx wrangler secret put GMAIL_TOKEN_ENCRYPTION_KEY --name msdn-membres
npx wrangler secret put GOOGLE_OAUTH_CLIENT_ID --name msdn-fondateur
npx wrangler secret put GOOGLE_OAUTH_CLIENT_SECRET --name msdn-fondateur
npx wrangler secret put GMAIL_TOKEN_ENCRYPTION_KEY --name msdn-fondateur
```

Le secret ne s’affiche pas dans la commande; ne le place pas en argument ou dans l’historique du terminal. `FIREBASE_SERVICE_ACCOUNT_JSON` et `FIREBASE_DATABASE_URL` doivent rester configurés selon les valeurs du projet Firebase déjà utilisé par MSDN. Toute rotation de `GMAIL_TOKEN_ENCRYPTION_KEY` rend les refresh tokens existants indéchiffrables : ne la fais pas sans stratégie de reconnexion/migration.

## Configuration Google OAuth à confirmer

Dans le projet Google Cloud associé au client OAuth Web :

1. Activer **Gmail API** et vérifier la configuration de l’écran de consentement OAuth.
2. Ajouter l’URI de redirection autorisée, exactement :
   `https://msdn-membres.msdigitalnetwork.workers.dev/fn/gmail-oauth/callback`
3. Conserver une seule paire client ID/secret cohérente dans les deux Workers.
4. En mode test, ajouter `msdigitalnetworkofficiel@gmail.com` comme utilisateur test. Pour une mise à disposition publique ou durable, vérifier les exigences de validation Google applicables aux scopes Gmail : `gmail.send` pour l’envoi et, seulement si la lecture des messages reçus est souhaitée, `gmail.readonly`.
5. Depuis MSDN → Fondateur → **MSDN MAIL CENTER**, lancer « Connecter Gmail », se connecter au compte officiel et accorder l’autorisation. L’activation de la lecture de boîte est distincte et demande un scope plus large.

L’envoi normal et l’historique n’exigent pas que le Fondateur ouvre Gmail. OAuth ouvre la page Google uniquement pour l’autorisation initiale ou la reconnexion. Chaque envoi doit être confirmé dans MSDN. Après un résultat incertain, vérifier l’état avant toute nouvelle tentative pour éviter un doublon.

## Tests locaux

Depuis `project/msdn_work/security/msdn-project/founder` :

```bash
npm ci
node scripts/test-gmail-mail-integration.mjs
node scripts/test-mail-center.mjs
npm run build
```

`npm test` exécute la suite Fondateur; le test Mail Center est désormais inclus. Ces contrôles automatisés couvrent le câblage et des invariants MIME, mais **ne remplacent pas** un test OAuth/Gmail réel. Aucun e-mail ne doit être envoyé en CI sans environnement de test et consentement explicite.

## Déploiement Cloudflare

Déployer d’abord le Worker Membres (OAuth/callback), puis le Worker Fondateur (UI/API). Cela redéploie les Workers existants depuis les dossiers complets et conserve leurs variables grâce à `--keep-vars`.

```bash
cd project/msdn_work/security/msdn-project/member
npm ci
npx wrangler deploy --keep-vars

cd ../founder
npm ci
node scripts/test-gmail-mail-integration.mjs
node scripts/test-mail-center.mjs
npm run build
npx wrangler deploy --keep-vars
```

Aucune migration D1 n’est requise par le Mail Center actuel. Ne lance pas de commande `d1 migrations apply` pour cette fonctionnalité. Après déploiement, vérifier le dashboard connecté avec le compte Fondateur, l’état de connexion Gmail et un essai vers une adresse de test explicitement autorisée. Ce ZIP ne contient aucune valeur secrète et ne déclenche aucun envoi à lui seul.

## Résultats de validation de cette archive

- Worker Fondateur : `npm test` réussi, y compris `test-gmail-mail-integration.mjs` et `test-mail-center.mjs`; `npm run build` réussi; `wrangler deploy --dry-run --keep-vars` réussi.
- Worker Membres : `node --check` sur le Worker et le module OAuth réussi; `wrangler deploy --dry-run --keep-vars` réussi. Le dry-run confirme les bindings et les assets, sans publication.
- La suite générale `npm test` du Worker Membres atteint un ancien contrôle SEO qui échoue sur un texte de titre attendu différent du contenu actuellement présent (`test-seo-2027.mjs`). Les contrôles précédents de cette suite ont passé; cet échec ne concerne pas le Mail Center. Il n’a pas été modifié pour éviter une retouche hors périmètre.
- Aucun test OAuth réel, accès Google Cloud, envoi d’e-mail réel ou déploiement n’a été effectué dans cette tâche. Les dry-runs Wrangler ne publient rien.
