# MSDN AI GROWTH — mise en ligne

Plateforme privée de MS DIGITAL NETWORK, 100 % Telegram, réservée au compte Fondateur.

## 1. Firebase Realtime Database (projet `ms-digital-network`)

1. Console Firebase → **Realtime Database** : la base existe déjà (celle des autres applications MSDN).
   MSDN AI GROWTH n'utilise **ni Firestore ni Firebase Storage**.
2. Console Firebase → Paramètres du projet → **Comptes de service** → « Générer une nouvelle clé privée ».
   Le contenu complet du fichier JSON devient le secret `FIREBASE_SERVICE_ACCOUNT_JSON`
   (le même que pour les autres applications).
3. Le compte de service doit avoir le rôle **Firebase Realtime Database Admin** ou **Firebase Admin**
   (c'est le cas du compte « firebase-adminsdk » par défaut).
4. Variable `FIREBASE_DATABASE_URL` : l'adresse de la base (la même que dans les autres applications).
   Sans elle, l'adresse par défaut `https://ms-digital-network-default-rtdb.firebaseio.com` est utilisée.
5. Les données sont sous le nœud `msdn_ai_growth`, séparées des autres applications. Règles : voir
   `deploy/database.rules.md` (rien à ajouter si la racine est déjà fermée).
6. Authentication → méthode **E-mail/Mot de passe** activée (déjà le cas pour les autres applications).

## 1 bis. Stockage des fichiers (Cloudflare R2)

La Bibliothèque envoie les fichiers par morceaux de 8 Mio vers le bucket R2 `msdn-growth-assets`. La limite applicative est de 200 Mio par fichier. Pour les documents de plus de 20 Mio, le fichier est conservé, mais l’extraction automatique du texte est volontairement désactivée pour éviter de charger un gros binaire dans la mémoire du Worker.

Créer le bucket une fois :

```bash
npx wrangler r2 bucket create msdn-growth-assets
```

Le binding `GROWTH_ASSETS_BUCKET` est défini dans `wrangler.toml`. Cloudflare R2 a une offre d’usage gratuit limitée ; vérifier les quotas du compte avant de stocker beaucoup de fichiers. Aucun service Cloudinary n’est requis pour le nouvel upload R2.

## 2. Accès Fondateur

Le serveur n'ouvre la plateforme qu'au compte dont l'UID est autorisé. Par défaut : l'UID Fondateur
déjà utilisé par les autres applications MSDN. Pour en autoriser un autre :

- secret ou variable `FOUNDER_UID` (plusieurs UID séparés par une virgule) ;
- ou Custom Claim Firebase `founder: true` posé avec le SDK Admin :
  `admin.auth().setCustomUserClaims(uid, { founder: true })`.

Connaître l'adresse e-mail ne suffit pas : le jeton de connexion est vérifié auprès de Google à chaque appel.

## 3. Secrets

| Nom | Rôle |
| --- | --- |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Accès serveur à Firebase Realtime Database |
| `FIREBASE_DATABASE_URL` | Variable : adresse de la Realtime Database (facultative, valeur par défaut du projet) |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Médias historiques / intégrations existantes ; la nouvelle bibliothèque utilise R2 |
| `TELEGRAM_BOT_TOKEN` | Jeton du bot (@BotFather) |
| `LOVABLE_API_KEY` | Clé serveur du connecteur Lovable AI Gateway |
| `LOVABLE_MODEL` | Modèle Lovable, par défaut `claude-opus-5-5` (Claude Opus 5.5) |
| `AI_PROVIDER` | `groq` par défaut dans `wrangler.toml` ; Groq est prioritaire lorsqu’une clé est configurée |
| `GROQ_API_KEY` | Clé du fournisseur texte principal |
| `GROQ_MODEL` | Modèle Groq facultatif (par défaut `openai/gpt-oss-20b`) |
| `GEMINI_API_KEY` ou `GEMINI_API_KEYS` | Facultatif si le coffre central est configuré ; clés historiques de secours pour le texte et les voix Gemini |
| `GEMINI_FALLBACK_MODEL` | Modèle texte de secours, par défaut `gemini-2.5-flash` |
| `GEMINI_TTS_MODEL` | Modèle TTS Gemini ; valeur par défaut `gemini-2.5-flash-preview-tts`, modifiable si Google retire ou renomme ce modèle |
| `MSDN_WORKER_INTERNAL_TOKEN` | Jeton interne aléatoire (au moins 32 caractères), identique sur Fondateur et Growth ; autorise uniquement le service binding Cron Fondateur à lancer Growth |
| `SETTINGS_ENCRYPTION_KEY` | Facultatif : permet d'enregistrer le jeton du bot depuis l'application |
| `FOUNDER_UID` | Facultatif : UID Fondateur autorisé |

Sur Cloudflare : `npx wrangler secret put NOM` dans ce dossier. Ne configure aucune URL Firebase Cloud Tasks ni aucun secret GROWTH_TASK_SECRET.

## 3 bis. Routage du sous-chemin `/growth`

Le domaine `msdigitalnetwork.site` associe `/growth*` au Worker `msdn-ai-growth`.
Le binding natif `[assets]` de Wrangler (`directory = ".output/public"`, `binding = "ASSETS"`),
sans `run_worker_first`, sert directement les fichiers précompilés sous `/growth/assets/`,
`/growth/icons/` et les fichiers PWA. Le script de build les copie dans le sous-dossier
`.output/public/growth/`. Le Worker contient un fallback Assets pour ces chemins si une requête
est transmise au code. Pour les pages SSR et API, il conserve le préfixe `/growth` pour TanStack,
à l’exception des appels `/growth/api/app`, `/growth/api/upload` et `/growth/api/chat`, dont
le préfixe est retiré afin d’atteindre les routes serveur correspondantes. Ce traitement est
dans `src/server.ts`.
Après toute modification de ce fichier, il faut reconstruire et redéployer le Worker.

## 4. Cloudflare

Méthode recommandée après les correctifs du 11/12/2026 : depuis la racine du projet,

```bash
bash deploy/DEPLOYER_MSDN_AI_GROWTH.sh
```

Le script installe les dépendances depuis `bun.lock`, compile l'application, vérifie la sortie Nitro `.output`, puis déploie le Worker `msdn-ai-growth`. Si tu préfères les commandes manuelles :

```bash
bun install --frozen-lockfile
bun run build
npx wrangler deploy
```

Le déclenchement des publications est ensuite configuré dans la section « Planificateur file D1/Cron Cloudflare » ci-dessous ; aucun Worker Cron distinct n’est nécessaire pour Growth.

## 5. Telegram

1. Ajouter le bot comme **administrateur** de chaque chaîne, avec le droit de publier.
2. Dans l'application : Telegram → « Vérifier et ajouter » avec `@nomdelachaine` ou l'identifiant `-100…`.
3. « Envoyer un test » : Telegram doit confirmer le message.

## Vérification des visuels et de la connexion (décembre 2026)

La page publique a été contrôlée à l’adresse `https://msdigitalnetwork.site/growth/`. Lors de ce contrôle, le HTML de la page répondait, mais les requêtes CSS, JavaScript et images servies sous `/growth/assets/` échouaient en HTTP 500. Sans CSS, les styles et icônes ne s’affichent pas correctement; sans les bundles JavaScript, React ne s’hydrate pas et le formulaire Firebase ne peut pas fonctionner normalement.

Le Worker conserve le binding `[assets]` vers `.output/public` (`ASSETS`), mais ne force plus l’exécution du Worker pour chaque fichier statique. Cloudflare peut donc servir directement les fichiers compilés. Le Worker conserve le proxy de secours des chemins `/growth/assets/`, `/growth/icons/` et des fichiers PWA; celui-ci retrouve aussi l’environnement Nitro via `__env__` si son renderer interne ne transmet pas l’argument `env`.

Après un déploiement autorisé, vérifier dans le navigateur les réponses HTTP 200 de `/growth/`, du CSS et du JavaScript fingerprintés présents dans son HTML, du logo/icône ainsi que de `/growth/manifest.webmanifest`. La connexion réelle n’a pas été testée avec un compte : aucun identifiant Fondateur n’a été fourni. Dans Firebase Console du projet `ms-digital-network`, confirmer que **Authentication → E-mail/Mot de passe** est activé, que `msdigitalnetwork.site` figure parmi les domaines autorisés, et que l’utilisateur Fondateur existe avec l’UID autorisé par Growth (variable `FOUNDER_UID` ou custom claim `founder: true`). La clé Firebase web côté client identifie le projet, mais ne remplace ni le compte ni l’autorisation Fondateur.

Le contrôle initial a été effectué sur l’URL publique ci-dessus; aucun déploiement Cloudflare de ces changements n’a été effectué dans le cadre de cette correction locale. Source de constat : [page MSDN AI Growth](https://msdigitalnetwork.site/growth/).

## 6. IA : bascule automatique Groq → Gemini 2.5 Flash

- Le Worker utilise Groq en premier (`AI_PROVIDER=groq`, valeur définie dans `wrangler.toml`).
- Si Groq renvoie un quota dépassé (`429`), un crédit épuisé, une clé refusée ou une panne temporaire, l’application passe à Gemini 2.5 Flash.
- `GEMINI_API_KEYS` permet d’ajouter plusieurs clés Google AI Studio ; elles sont essayées une par une avant le fournisseur suivant.
- Lovable est conservé en troisième recours lorsqu’il est configuré.
- Les modules de voix (TTS) continuent d’utiliser l’API audio Gemini et son propre quota.
- Le compteur « Utilisation de l’IA ce mois » (appels et jetons) est enregistré dans Realtime Database (`msdn_ai_growth/ai_usage/AAAA-MM`).
- Les clés restent dans les secrets Wrangler et ne sont jamais incluses dans l’archive ou le navigateur.

## 7. Vérifier après la mise en ligne

1. Ouvrir l'application et se connecter avec le compte Fondateur.
2. Paramètres → « Connexions » : chaque ligne doit être verte (Firebase, Cloudinary, Telegram, IA, diffusion).
   Bibliothèque → envoyer un petit PDF : il ne doit pas afficher « Non conservé dans Cloudinary ».
3. Si le tableau de bord affiche « Firebase n'est pas encore relié au serveur », le secret
   `FIREBASE_SERVICE_ACCOUNT_JSON` manque ou est incomplet : le remettre avec
   `npx wrangler secret put FIREBASE_SERVICE_ACCOUNT_JSON` (coller tout le fichier JSON).
   Ce message est une réponse normale de l'application (code 409), pas une panne.
4. Telegram → « Envoyer un test », puis Publications → programmer une publication de test.

## Planificateur IA en arrière-plan

Le Planificateur IA crée un contenu à partir des consignes du Fondateur et le publie sur la chaîne Telegram sélectionnée à la fréquence choisie (toutes les 4, 8 ou 12 heures, quotidiennement, deux fois par semaine ou hebdomadairement). Le navigateur n'a pas besoin de rester ouvert ; le Cron existant du Worker Fondateur déclenche le moteur Growth par service binding et la file D1 conserve les échéances. Realtime Database conserve l'état et l'historique, mais ne déclenche pas elle-même le travail à une heure future. Chaque plan exige une autorisation de publication explicite, et peut être suspendu, repris ou supprimé depuis la page Planificateur.

### Planificateur D1 + Cron Cloudflare (sans Firebase Cloud Tasks)

La file de tâches est stockée dans la base Cloudflare D1 `msdn-growth-engine`. Le Cron `*/5 * * * *` déjà actif du Worker Fondateur déclenche le Worker Growth par le service binding Cloudflare `GROWTH`. Cela évite d'ajouter un sixième Cron au compte, qui avait atteint sa limite de déclencheurs, tout en conservant le moteur d'exécution dans le Worker Growth. Les tâches sont dans D1. Firebase Authentication et Realtime Database restent utilisés pour la connexion du Fondateur et les données métier ; ils ne programment plus les publications.

**Configuration initiale :**

1. Vérifie que la base D1 `msdn-growth-engine` existe et que son identifiant correspond à `database_id` dans `wrangler.toml`.
2. Vérifie le binding `DB` dans `growth/MSDN_AI_GROWTH/wrangler.toml`. Vérifie aussi le service binding `GROWTH` dans `security/msdn-project/founder/wrangler.toml` et le Cron `*/5 * * * *` déjà présent sur ce Worker Fondateur. Le Worker Growth ne déclare volontairement pas un Cron supplémentaire.
3. Applique les migrations sans supprimer les données :

```bash
npx wrangler d1 migrations apply msdn-growth-engine --remote
```

4. Crée le bucket R2 si ce n’est pas déjà fait :

```bash
npx wrangler r2 bucket create msdn-growth-assets
```

5. Génère un jeton interne aléatoire (par exemple `openssl rand -hex 32`) et configure exactement la même valeur comme secret `MSDN_WORKER_INTERNAL_TOKEN` sur les Workers Fondateur et Growth. Il protège le déclenchement interne via service binding ; il ne remplace ni Firebase Auth ni les autorisations du Fondateur. Configure aussi les secrets nécessaires (les secrets existants restent dans le tableau Cloudflare) :

```bash
npx wrangler secret put FIREBASE_SERVICE_ACCOUNT_JSON
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put GROQ_API_KEY
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put MSDN_WORKER_INTERNAL_TOKEN
# Optionnel si le modèle par défaut n'est plus disponible :
npx wrangler secret put GEMINI_TTS_MODEL
```

`FIREBASE_DATABASE_URL`, `FOUNDER_UID`, `AI_PROVIDER` et les autres réglages peuvent rester en variables si le projet les utilise déjà. Ne configure plus `FIREBASE_TASKS_URL` ni `GROWTH_TASK_SECRET` : ils ne font plus partie du planificateur.

6. Depuis le dossier du Worker Fondateur, configure le même secret interne puis redéploie aussi le Worker Fondateur pour activer le service binding :

```bash
cd ../../security/msdn-project/founder
npx wrangler secret put MSDN_WORKER_INTERNAL_TOKEN
npx wrangler deploy --keep-vars
cd ../../../growth/MSDN_AI_GROWTH
```

7. Installer, compiler et déployer Growth :

```bash
bun install --frozen-lockfile
bun run build
npx wrangler deploy
```

8. Dans Growth → Paramètres, vérifie l’état D1/Cron, puis programme un message de test à une échéance proche. Pour le canal `@MSDNOfficiel`, le bot doit être administrateur et avoir le droit de publier.

**Sécurité de publication :** les publications créées manuellement restent soumises à validation humaine. Une automatisation récurrente ne peut publier sans validation par message qu’après activation explicite et confirmation du Fondateur dans le formulaire du plan. Les tâches sont enregistrées dans D1 avec statut, tentatives et historique.


### Voix des formations avec Gemini

Dans la page d’une formation, ajoute ou vérifie d’abord une connexion Google Gemini dans Growth → Paramètres → Fournisseurs IA & clés API, sélectionne une voix Gemini puis choisis « Voix » sur une leçon. Après confirmation, Growth essaie les connexions Gemini actives une par une, génère un WAV et le transmet à la chaîne Telegram configurée sous forme de document audio. Le bot doit être administrateur. Les clés Gemini du coffre partagé sont essayées dans l’ordre défini dans Growth → Paramètres → Fournisseurs IA & clés API. Les secrets `GEMINI_API_KEY` et `GEMINI_API_KEYS` restent compatibles comme secours historique ; ils ne sont pas obligatoires si le coffre partagé et son chiffrement fonctionnent. Le modèle est configurable avec `GEMINI_TTS_MODEL`. Vérifie dans Google AI Studio que le modèle TTS choisi est actif pour ton compte et respecte ses quotas. Cette génération utilise le quota Gemini ; elle n’est pas garantie illimitée ni gratuite à tout volume.

### Notifications par plateforme

Le Founder Center peut envoyer une notification ciblée aux appareils abonnés de l’application Members ou de MS Digital Shop. Les abonnements et annonces sont enregistrés dans des branches Realtime Database séparées pour éviter qu’une annonce Shop apparaisse chez les membres (et inversement). Configure `MSDN_MEMBER_URL` et, si nécessaire, `MSDN_SHOP_URL` sur le Worker Fondateur. Pour Shop, l’URL par défaut est `https://msdigitalnetwork.site/shop/`. Le Worker Fondateur vérifie également que la clé publique exposée par Shop correspond à sa propre clé VAPID. Configure la même paire `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` et le même `VAPID_SUBJECT` sur les Workers Fondateur, Membres et Shop ; le contrôle automatique compare Members et Shop. Les annonces in-app sont écrites même si aucun appareil n’a activé Web Push ; dans ce cas elles apparaissent à la prochaine ouverture de l’application. Les notifications ciblées par plateforme disponibles sont Members et Shop ; l’envoi vers une autre plateforme nécessite d’intégrer explicitement son application, sa branche Realtime et ses abonnements.


## Fournisseurs IA et bascule automatique Groq → Gemini 2.5

Pour que Growth AI continue à générer lorsqu'une clé Groq atteint son quota, configure les secrets suivants sur le Worker `msdn-ai-growth` :

- `GROQ_API_KEY` : clé Groq principale.
- `AI_PROVIDER=groq` : sélectionne Groq comme fournisseur prioritaire.
- `GEMINI_API_KEY` ou `GEMINI_API_KEYS` : clé(s) Google AI Studio utilisées en secours. `GEMINI_API_KEYS` accepte plusieurs clés séparées par une nouvelle ligne, une virgule ou un point-virgule.
- `GEMINI_FALLBACK_MODEL=gemini-2.5-flash` : modèle de secours explicite. C'est également le modèle par défaut du fallback.

Lorsque Groq renvoie une limite `429`, un crédit épuisé, une clé refusée ou une erreur temporaire, Growth AI tente automatiquement Gemini 2.5 Flash. Si plusieurs clés Gemini sont configurées, elles sont essayées successivement. Si aucun fournisseur configuré ne répond, la génération renvoie une erreur lisible sans effacer les contenus déjà sauvegardés.

Les clés restent des secrets Cloudflare : ne les place jamais dans `wrangler.toml`, dans le code du navigateur ou dans un fichier `.env` ajouté à l'archive. Exemple de configuration depuis le terminal :

```sh
npx wrangler secret put GROQ_API_KEY
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put AI_PROVIDER
npx wrangler secret put GEMINI_FALLBACK_MODEL
```

Saisis chaque valeur lorsqu'elle est demandée par Wrangler. Pour plusieurs clés, utilise `GEMINI_API_KEYS` au lieu de `GEMINI_API_KEY`, avec une clé par ligne.
