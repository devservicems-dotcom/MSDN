# MS Digital Network — portail Fondateurs

Ce dossier contient le **Cloudflare Worker avec Static Assets** du Founder Center. Il ne s'agit pas d'un projet Cloudflare Pages : le point d'entrée serveur est `src/worker.js`, les pages sont servies depuis `public/` et les handlers backend se trouvent dans `server/`.

## Commandes locales

Prérequis : Node.js 22.

```bash
npm ci
npm test
npm run build
npm run dev
```

Déploiement manuel (depuis ce dossier) :

```bash
npm run deploy
```

## Connexion et cofondateurs

Le portail public est `/fondateur/`. Le formulaire unique accepte l'adresse e-mail Firebase ou l'identifiant d'un ancien cofondateur. Les identifiants historiques passent par `/fn/cofounder-accounts`, qui vérifie le compte côté serveur avant de délivrer un jeton Firebase personnalisé.

Un nouveau collaborateur doit d'abord recevoir une invitation nominative créée par le fondateur principal. Il ouvre le formulaire « J'ai reçu une invitation — créer mon compte » avec la même adresse e-mail, crée son compte Firebase et vérifie son adresse. Le Worker `bootstrap` rattache ensuite le compte à l'invitation et applique les permissions attribuées. L'invitation ne remplace pas la vérification e-mail.

## Routes backend

Le Worker exécute les handlers de `server/` sur `/fn/<nom>` et `/api/v1/*`. Les autres requêtes servent les fichiers de `public/` via le binding `ASSETS`. Ne déplace pas les fonctions dans `cloudflare/functions` : ce chemin n'est pas utilisé par cette architecture.

## Firebase partagé

Utiliser le même projet Firebase `ms-digital-network` et la même Realtime Database que l'application Membres. Les contrôles fondateur et cofondateur sont réalisés côté serveur par Firebase Admin. Déployer les règles du fichier `database.rules.json` dans Realtime Database ; ne pas rendre la base publiquement lisible ou modifiable.

## Firebase Realtime Database sur Cloudflare Workers

Les handlers gardent les appels `getDatabase(app).ref(...)` de l'Admin SDK, mais la couche de données utilisée sur Workers est `server/_cloudflare-database.js` : elle communique avec l'API REST Realtime Database en HTTPS et obtient un jeton OAuth signé avec le compte de service via Web Crypto. Les transactions utilisent `X-Firebase-ETag` et `If-Match` pour effectuer une mise à jour conditionnelle et réessayer en cas de conflit. Aucune nouvelle variable n'est requise : `FIREBASE_DATABASE_URL` et `FIREBASE_SERVICE_ACCOUNT_JSON` restent nécessaires.

Le test local `npm test` couvre le comportement REST simulé, y compris un conflit ETag, mais il ne remplace pas un test réel avec le projet Firebase de production. Après déploiement, vérifier la connexion Fondateur, les écritures de contenu, les invitations et les opérations de portefeuille avant toute opération financière réelle.

## Variables et secrets Cloudflare

Configurer dans **Workers & Pages → msdn-fondateur → Settings → Variables and Secrets** les valeurs nécessaires. Les noms disponibles sont documentés dans `.env.example`. Pour les boutiques Chariow personnelles, configure `SETTINGS_ENCRYPTION_KEY` comme **Secret** (32 caractères minimum) sur les deux Workers et conserve exactement la même valeur. La clé centrale du Fondateur peut être fournie par `CHARIOW_API_KEY` ou enregistrée depuis le Founder Center ; les clés individuelles sont enregistrées chiffrées par utilisateur. `CHARIOW_API_KEY` et `SETTINGS_ENCRYPTION_KEY` ne doivent jamais être placées dans les fichiers `public/` ni dans GitHub. Ajouter les clés privées, mots de passe et JSON du compte de service comme **Secrets**, jamais dans GitHub.

Variables serveur principales :
- `FIREBASE_DATABASE_URL`
- `FIREBASE_SERVICE_ACCOUNT_JSON`
- `ADMIN_UID` et `FOUNDER_OWNER_UID` (UID du fondateur principal)
- `KOMIPAY_LOGIN`, `KOMIPAY_PASSWORD`, `KOMIPAY_API_KEY` et `KOMIPAY_ENV`
- `MSDN_MEMBER_URL` pour les liens et notifications vers le Worker Membres
- Les variables Agora, Cloudinary, Chariow, Google Gemini, VAPID et TOTP seulement pour les modules correspondants
- `GROQ_API_KEY` : fournisseur de texte principal pour l’assistant Fondateur et les fonctions textuelles.
- `GEMINI_API_KEY` ou `GEMINI_API_KEYS` : secours automatique Groq → Gemini 2.5 Flash ; plusieurs clés sont essayées successivement.
- `GEMINI_FALLBACK_MODEL` : `gemini-2.5-flash` par défaut lorsque Groq atteint une limite ou est indisponible.
- `GROQ_MODEL` : modèle Groq principal facultatif.

Les générations image, vidéo et audio du Studio IA Fondateur utilisent l’API média Gemini (pas l’API texte Groq) ; la rotation des clés Gemini continue à s’appliquer à ces médias. Ajoute les clés comme **Secrets** Cloudflare, jamais dans les fichiers publics, Git ou `wrangler.toml`.

## Tâches et retraits

Une preuve approuvée crédite `taskBalance` une seule fois, avec un marqueur d'idempotence `taskRewardIds`. Le solde de retrait additionne le solde principal et les récompenses de tâches.

Pour les nouvelles demandes, le montant est déjà débité du portefeuille membre dès la soumission. L'action **Approuver** ne débite donc rien de plus et ne confirme pas un transfert réel. Le fondateur effectue le transfert par son moyen de paiement externe, puis choisit **Marquer comme payé** et saisit la référence ; cette action enregistre le paiement sans second débit. En cas de refus, le Worker membre rembourse automatiquement le montant une seule fois. Les demandes historiques marquées `reserved: true` conservent leur ancien circuit de débit au paiement ou de libération au refus. Cette archive ne contient pas de connecteur de paiement automatique des retraits.

## Déploiement GitHub → Cloudflare

Pour le dépôt commun, consulter le `README.md` à la racine. Dans Workers Builds, connecter le dépôt, choisir le dossier racine `founder`, puis configurer :
- Build command : `npm run build`
- Deploy command : `npm run deploy`
- Worker Cloudflare : `msdn-fondateur` (doit correspondre à `name` dans `wrangler.toml`)

Le Worker Membres est un deuxième projet distinct, construit depuis le dossier `member`.


Messagerie et e-mails : le module d’envoi actuel utilise Gmail API avec OAuth (et non Resend). Configure `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` et `GMAIL_TOKEN_ENCRYPTION_KEY` dans les Secrets Cloudflare du Worker Fondateur, puis connecte le compte Gmail depuis Fondateur → Paramètres → Messagerie officielle MSDN. Les valeurs réelles doivent rester dans les Secrets Cloudflare. `RESEND_API_KEY` et `MAIL_FROM` ne sont pas utilisés par le module d’envoi actuel.

### Messagerie officielle Gmail (OAuth)

Le Worker Fondateur utilise Gmail API pour les invitations et les e-mails avec PDF. Dans les Secrets Cloudflare du Worker `msdn-fondateur`, ajouter les mêmes valeurs que dans `msdn-membres` pour : `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` et `GMAIL_TOKEN_ENCRYPTION_KEY`. La clé de chiffrement doit être strictement identique sur les deux Workers, car le jeton OAuth est stocké chiffré dans la base Firebase partagée. La connexion se lance depuis Fondateur → Paramètres → Messagerie officielle MSDN. Aucun envoi n'est effectué tant que Gmail n'est pas connecté.

Attention : tant que l'application Google OAuth est en mode `Test` et utilise `gmail.send`, le jeton de renouvellement expire au bout de 7 jours. Pour un usage durable, préparer la publication et la vérification Google requise pour ce champ d'application sensible. Voir la documentation Google officielle : https://developers.google.com/identity/protocols/oauth2 et https://developers.google.com/workspace/gmail/api/auth/scopes.


## Centre MSDN DELIVERY & SECURITY

Le menu **MSDN DELIVERY & SECURITY** est réservé au rôle Fondateur principal (`self.owner`). Il affiche les demandes livreurs, leur disponibilité, les missions, l'historique des transferts et les litiges. Les actions approuver, refuser, suspendre, rétablir et résoudre un litige sont revérifiées côté Worker Membres ; cacher le menu dans le navigateur ne constitue pas le contrôle de sécurité.

Le Worker Fondateur transmet `POST /fn/delivery-admin` au Worker Membres avec le binding `MEMBER` déjà défini dans ce fichier `wrangler.toml`. L'API Membres vérifie le jeton Firebase et l'UID du Fondateur principal. Aucune nouvelle variable Cloudflare n'est requise pour cette première intégration.

Déployer les Workers Membres et Fondateur ensemble, puis tester avec un compte acheteur, un compte vendeur, un compte livreur approuvé et le compte Fondateur principal. Ne pas valider une mission de production avec un achat réel pendant le simple contrôle d'interface.
