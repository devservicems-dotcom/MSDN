# MS Digital Network — application Membres

Ce dossier contient un **Cloudflare Worker avec Static Assets** pour le site public et l'espace membre. Il ne s'agit pas d'un projet Cloudflare Pages : le point d'entrée serveur est `src/worker.js`, les pages se trouvent dans `public/` et les fonctions backend sont dans `server/`.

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

## Routes backend

Le Worker exécute les handlers de `server/` sur `/fn/<nom>` et `/api/v1/*`. Les autres requêtes servent les fichiers de `public/` via le binding `ASSETS` défini dans `wrangler.toml`. Ne déplace pas les fonctions dans `cloudflare/functions` : ce dossier n'est pas utilisé par cette architecture.

## Firebase partagé

Utiliser le projet Firebase `ms-digital-network` et la même Realtime Database que le Founder Center. Ajouter le domaine public du Worker Membres (et le domaine personnalisé éventuel) dans **Firebase Authentication → Authorized domains**. Le navigateur utilise le chemin de données `msdn/v3`.

Les règles Realtime Database doivent être celles du fichier `database.rules.json`. Ne pas ouvrir la base avec `.read: true` ou `.write: true`.

## Variables et secrets Cloudflare

Configurer dans **Workers & Pages → msdn-membres → Settings → Variables and Secrets** les valeurs nécessaires à ce Worker. Les noms disponibles sont documentés dans `.env.example`. Pour les boutiques Chariow personnelles, configure `SETTINGS_ENCRYPTION_KEY` comme **Secret** (32 caractères minimum) sur les deux Workers et conserve exactement la même valeur. La clé centrale du Fondateur peut être fournie par `CHARIOW_API_KEY` ou enregistrée depuis le Founder Center ; les clés individuelles sont enregistrées chiffrées par utilisateur. `CHARIOW_API_KEY` et `SETTINGS_ENCRYPTION_KEY` ne doivent jamais être placées dans les fichiers `public/` ni dans GitHub. Les clés privées et mots de passe doivent être ajoutés comme **Secrets**, jamais dans `public/` ni dans GitHub.

Variables serveur principales :
- `FIREBASE_DATABASE_URL`
- `FIREBASE_SERVICE_ACCOUNT_JSON`
- `ADMIN_UID` et `FOUNDER_OWNER_UID` (même UID du fondateur principal)
- `KOMIPAY_LOGIN`, `KOMIPAY_PASSWORD`, `KOMIPAY_API_KEY` et `KOMIPAY_ENV` pour les paiements KomiPay
- Les clés Agora, Cloudinary, Chariow, Google Gemini et VAPID seulement pour les modules correspondants
- `GROQ_API_KEY` : fournisseur de texte principal pour l’assistant et les générations textuelles du Studio IA.
- `GEMINI_API_KEY` ou `GEMINI_API_KEYS` : secours automatique après quota, clé refusée ou panne Groq. Plusieurs clés dans `GEMINI_API_KEYS` peuvent être séparées par des retours à la ligne, virgules ou points-virgules.
- `GEMINI_FALLBACK_MODEL` : modèle de secours, `gemini-2.5-flash` par défaut lorsque Groq est configuré.
- `GROQ_MODEL` : modèle Groq principal facultatif.

Pour le texte, le chemin est **Groq → Gemini 2.5 Flash → Grok (xAI)** si les clés correspondantes sont configurées. Les générations image, vidéo et audio utilisent l’API média Gemini et ne peuvent pas être remplacées par Groq ; elles disposent en revanche de la rotation entre les clés Gemini configurées. Les clés doivent être ajoutées comme **Secrets** dans Cloudflare, jamais dans `public/`, Git ou `wrangler.toml`.

Le fichier `public/utilisateur/firebase-config.js` contient la configuration web publique Firebase ; il ne doit jamais contenir le compte de service Firebase ni les secrets des prestataires.

## Authenticator des membres et retraits

L’Authenticator TOTP des membres est facultatif pour la connexion, mais obligatoire pour toute nouvelle demande de retrait. L’activation se fait dans **Paramètres → Sécurité → Authenticator**, avec Google Authenticator ou Microsoft Authenticator. La configuration doit être terminée en scannant le QR code et en confirmant un code valide. La désactivation demande également un code valide ; un membre qui désactive la fonction devra la réactiver avant de demander un retrait.

**Secret Cloudflare obligatoire avant le déploiement :** créer une clé aléatoire de 32 octets (par exemple `openssl rand -hex 32`) et l’enregistrer comme Secret `MEMBER_TOTP_ENCRYPTION_KEY` dans **Workers & Pages → msdn-membres → Settings → Variables and Secrets**. Ne pas inscrire la valeur dans le dépôt, dans un fichier public ou dans un message. Le Worker chiffre le secret TOTP individuel avec AES-256-GCM avant de l’enregistrer dans Firebase. Sans ce secret Cloudflare, l’activation échoue volontairement et les retraits des membres restent bloqués jusqu’à la configuration correcte.

Le code TOTP est vérifié côté serveur lors de la demande de retrait. Chaque code ne peut être utilisé qu’une seule fois. Le code d’activation et le code de retrait ne sont pas envoyés à Firebase depuis le navigateur pour écriture directe.

## Inscription membre

Le formulaire crée d'abord un utilisateur Firebase Authentication, tente l'envoi de l'e-mail de vérification via le Worker puis enregistre le profil sous `msdn/v3/users/<uid>`. Un échec du fournisseur e-mail n'interrompt pas la création du profil : l'écran de vérification affiche l'erreur et permet un renvoi. Le message « envoi confirmé » n'apparaît que si l'API renvoie un JSON valide avec `ok: true`. Le statut `emailVerified` est rechargé depuis Firebase avant de laisser entrer un membre. L'adresse de retour doit être autorisée dans Firebase Authentication.

## Déploiement GitHub → Cloudflare

Pour le dépôt commun, consulter le `README.md` à la racine. Dans Workers Builds, connecter le dépôt, choisir le dossier racine `member`, puis configurer :
- Build command : `npm run build`
- Deploy command : `npm run deploy`
- Worker Cloudflare : `msdn-membres` (doit correspondre à `name` dans `wrangler.toml`)

Le Worker Fondateur est un deuxième projet distinct, construit depuis le dossier `founder`.

## Connexion Gmail OAuth — e-mails MSDN personnalisés

Le Worker Membres expose désormais les routes OAuth suivantes :
- Démarrage (POST authentifié par le compte Fondateur) : `/fn/gmail-oauth/start`
- URI de redirection Google à enregistrer exactement :
  `https://msdn-membres.msdigitalnetwork.workers.dev/fn/gmail-oauth/callback`

Secrets Cloudflare requis sur le Worker `msdn-membres` :
- `GOOGLE_OAUTH_CLIENT_ID` : identifiant OAuth du client Web Google.
- `GOOGLE_OAUTH_CLIENT_SECRET` : secret OAuth du client Web Google.
- `GMAIL_TOKEN_ENCRYPTION_KEY` : 32 octets aléatoires, encodés en hexadécimal (64 caractères) ou base64.
- Les variables Firebase existantes `FIREBASE_SERVICE_ACCOUNT_JSON` et `FIREBASE_DATABASE_URL` doivent rester configurées.

Le démarrage OAuth est réservé à l'UID Fondateur défini dans le code. L'autorisation demande uniquement `https://www.googleapis.com/auth/gmail.send`, utilise `access_type=offline` et `prompt=consent`. Le jeton de renouvellement est chiffré AES-256-GCM avant d'être enregistré dans Firebase Realtime Database.

Le Worker utilise Firebase Admin pour générer les liens d'action, puis Gmail API via le jeton OAuth chiffré pour envoyer les modèles HTML MSDN (vérification, bienvenue et réinitialisation). L'endpoint de vérification retourne une erreur si Gmail ne confirme pas un identifiant de message. La route de renvoi est limitée à 3 demandes par UID sur 15 minutes. Le succès technique signifie que Gmail API a accepté le message ; seule une vérification réelle de la boîte du destinataire confirme sa réception. La route de réinitialisation conserve volontairement une réponse générique afin de ne pas révéler si une adresse possède un compte.

### Correctif de routage OAuth Google — 22 novembre 2026

Cette archive corrige le routage des sous-chemins `/fn/gmail-oauth/start` et `/fn/gmail-oauth/callback`. Déployer cette archive sur le Worker Membres avant de configurer le client OAuth Google. La route callback exacte reste :
`https://msdn-membres.msdigitalnetwork.workers.dev/fn/gmail-oauth/callback`


## Retraits — débit immédiat et remboursement

Pour une nouvelle demande, le montant brut est débité du solde principal puis, si nécessaire, du solde des récompenses de tâches dès sa soumission (transaction Firebase atomique). Le profil conserve un journal idempotent `withdrawalDebitLedger` avec la répartition du débit. En cas de refus ou d'annulation, le montant est recrédité une seule fois à partir de ce journal. Une demande marquée payée ne provoque aucun second débit : l'équipe doit effectuer le transfert externe puis saisir sa référence. Les anciennes demandes avec `reserved: true` gardent leur ancien traitement de libération de réservation. Le déploiement doit être effectué après sauvegarde et tests sur un compte de test, jamais en modifiant manuellement les soldes de production.


## MSDN DELIVERY — première intégration

L'espace **MSDN DELIVERY** est intégré à l'application Membres : acheteurs, vendeurs et livreurs utilisent le même compte Firebase. L'interface est accessible depuis le menu de l'espace membre ; aucune application livreur séparée n'est créée.

Le Worker expose `POST /fn/delivery`. Toutes les opérations vérifient le jeton Firebase côté serveur et utilisent la Realtime Database partagée sous `msdn/v3/delivery`. Les commandes proposées proviennent des commandes vendeur existantes sous `msdn/v3/shop` et doivent être payées et contenir un article de type `physique`.

Fonctions de cette première étape : demande et examen Fondateur des profils livreurs, disponibilité en ligne/hors ligne, proposition et réponse aux missions, prise en charge, transfert entre livreurs avec historique et validation atomique de l'index de commande, GPS limité à une mission avec consentement explicite, dernière position datée, code acheteur à six chiffres (hachage côté serveur, 30 minutes, cinq essais), signalement d'un litige et notifications via le service MSDN existant.

**Configuration supplémentaire : aucune variable ou clé API nouvelle.** Conserver les secrets Firebase déjà configurés : `FIREBASE_DATABASE_URL` et `FIREBASE_SERVICE_ACCOUNT_JSON`. Le Worker Fondateur utilise le binding de service `MEMBER` déjà défini dans `founder/wrangler.toml`. L'UID Fondateur principal est vérifié côté serveur via `FOUNDER_OWNER_UID`, `ADMIN_UID`, `FOUNDER_UID` ou la valeur de secours du projet.

Limites importantes : le navigateur Android peut interrompre la géolocalisation lorsque l'application est en arrière-plan ; l'interface signale cette limite et affiche l'heure de la dernière position. Une position GPS n'est pas une preuve autonome de remise. Cette première étape n'effectue aucun remboursement, séquestre ou transfert KomiPay. Les preuves alternatives au code, rappels d'échéance et scénarios de non-réception restent à compléter.

Contrôles ciblés : `node scripts/test-delivery-logic.mjs` et `node scripts/test-delivery-server-security.mjs`. Ils complètent la suite existante ; ils ne remplacent pas un test réel sur Firebase/Cloudflare.
