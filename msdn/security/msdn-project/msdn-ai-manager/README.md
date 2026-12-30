# MS NEXUS AI — Manager unifié

Ce dossier contient le **Worker unique** `msdn-ai-manager`. Il réutilise les services Fondateur et Membres par bindings Cloudflare, sans créer une deuxième API métier publique.

## Interface unique

`public/index.html` est la source d’interface publiée. Le Worker route les appels `/api/*` vers l’API et transmet les autres requêtes au binding Cloudflare `ASSETS`. Les copies HTML embarquées dans le Worker ont été supprimées pour éviter les écrans différents entre prévisualisation et production. La navigation est regroupée par fonction sans retirer de rubrique.

## Ce qui est inclus

- Connexion Firebase côté navigateur; les jetons sont vérifiés par les routes sécurisées du service Fondateur.
- Tableau de bord avec données des services MSDN.
- Lecture des rubriques Fondateur avec vérification des permissions côté serveur.
- Assistant Workers AI pour analyse et rédaction de contenus.
- Telegram Bot API : état, réception webhook, envoi de test et publication manuelle confirmée.
- Google Drive : dépôt confirmé de documents texte/Markdown/HTML/JSON dans un dossier partagé.
- Journal d'audit et stockage technique Telegram dans la base D1 existante. Les tables `settings`, `audit_logs`, `telegram_chats`, `telegram_publications` et `support_messages` sont créées automatiquement au premier appel API ; aucune migration manuelle n'est nécessaire.

## Bindings Cloudflare déjà présents sur le Worker contrôlé

La base `msdn-ai-manager-db` contient actuellement 15 tables (dont `settings`, `audit_logs`, `telegram_chats`, `telegram_publications` et `support_messages`). Le Worker vérifie/crée de façon idempotente les tables dont il a besoin avant d'exécuter les requêtes. Les autres tables déjà présentes sont conservées : ne pas vider ni recréer cette base pendant un déploiement.

- `AI` : Workers AI
- `DB` : `msdn-ai-manager-db`
- `FOUNDER` : `msdn-fondateur`
- `MEMBER` : `msdn-membres`
- Variables publiques : `FOUNDER_URL`, `MEMBER_URL`

Le fichier `wrangler.toml` décrit ces mêmes bindings. Il ne contient aucune valeur secrète.

## Variables que le fondateur doit ajouter

Dans **Cloudflare → Workers & Pages → msdn-ai-manager → Settings → Variables and Secrets** :

| Nom | Type | Obligatoire | Utilité |
|---|---|---:|---|
| `TELEGRAM_BOT_TOKEN` | Secret | Oui, pour Telegram | Jeton obtenu auprès de @BotFather |
| `TELEGRAM_WEBHOOK_SECRET` | Secret | Oui, pour le webhook | Secret aléatoire d'au moins 32 caractères, lettres/chiffres/tiret/tiret bas |
| `TELEGRAM_CHAT_ID` | Variable (texte) | Recommandé | Chat/canal par défaut pour les tests et publications |
| `GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON` | Secret | Facultatif | JSON complet du compte de service Google qui a accès au dossier Drive |
| `GOOGLE_DRIVE_FOLDER_ID` | Variable (texte) | Facultatif | Identifiant du dossier Drive partagé avec le compte de service |

**Ne colle jamais les valeurs secrètes dans GitHub ou dans la conversation.** Les secrets doivent être ajoutés uniquement dans Cloudflare.

### Telegram

1. Ajoute le bot au canal ou groupe cible et accorde-lui le droit de publier.
2. Ajoute `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` et si possible `TELEGRAM_CHAT_ID`.
3. Ouvre le Manager, connecte-toi comme fondateur, puis utilise **Telegram → Configurer le webhook**.
4. Clique sur **Envoyer un test**. Le tableau affiche les chats reçus par le webhook et les publications récentes.

Le Manager utilise la **Telegram Bot API**. Les valeurs `API_ID` et `API_HASH` de `my.telegram.org` ne sont pas utilisées pour cette intégration bot; le bot token de @BotFather est nécessaire.

### Google Drive

1. Active l'API Google Drive pour le projet du compte de service.
2. Partage le dossier Drive cible avec l'adresse `client_email` du compte de service, avec le rôle Éditeur.
3. Ajoute le JSON du compte de service comme secret `GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON`.
4. Ajoute l'ID du dossier comme variable `GOOGLE_DRIVE_FOLDER_ID`.
5. Depuis le Manager, colle le texte du document et confirme l'envoi.

La clé privée du compte de service ne doit jamais être publiée. Le compte de service doit être autorisé à accéder au dossier cible.

## Déploiement

Le fichier Wrangler décrit les bindings existants. Le workflow GitHub `MS Digital Network · Publish Workers` publie également ce Worker après les services Fondateur, Membres et Founder MCP. La publication nécessite un déclenchement manuel (`workflow_dispatch`) ou un commit de fusion sur `main` portant le marqueur explicite `[deploy-msdn]` ; un push ordinaire ne publie rien. Le workflow exécute auparavant les prévols build, tests et `node scripts/deploy-cloudflare-api.mjs --dry-run` des quatre services. Le déploiement manuel reste possible :

```bash
node ../scripts/deploy-cloudflare-api.mjs
```

Conserver les bindings `ASSETS`, `AI`, `DB`, `FOUNDER` et `MEMBER`, puis contrôler après publication :

- `/` (interface servie par `ASSETS`)
- `/api/health`
- Connexion du fondateur et lecture de la vue d'ensemble.
- Lecture des rubriques MSDN.
- Test Telegram et réception du webhook.
- Dépôt d'un document dans Drive si Drive est activé.

Ne pas supprimer les services FOUNDER/MEMBER ni remplacer la base D1.

## Garde-fous

- Le Manager ne fait aucune écriture de paiement, retrait, solde, commission ou abonnement.
- Les rubriques MSDN sont transmises au service Fondateur qui conserve ses vérifications de jeton et de permission.
- Les publications Telegram et envois Drive exigent une confirmation explicite.
- Les textes envoyés vers Telegram ou Drive sont limités en taille et les actions sont journalisées.
- Le Manager ne lit ni n'affiche les valeurs secrètes.
- Le webhook Telegram exige l'en-tête secret configuré auprès de Telegram.

## Limites connues

- Les secrets Telegram (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`) et les paramètres Google Drive (`GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON`, `GOOGLE_DRIVE_FOLDER_ID`) ne sont pas déclarés dans les bindings actuellement inspectés de `msdn-ai-manager`; ces intégrations restent donc à activer.
- L'éditeur Drive traite des documents textuels (Markdown/HTML/JSON) jusqu'à 2 Mo; ce n'est pas un outil de conversion PDF ni de dépôt de fichiers binaires.
- La création de formations dans l'espace membre n'est pas ajoutée ici : le service Fondateur actuel expose la lecture de ses catalogues, mais pas d'action de création de formation/ebook dans la route MSDN utilisée. Le Manager évite donc d'écrire dans une source de données différente et de créer des formations invisibles aux membres.


## Fournisseurs IA et secours Groq → Gemini 2.5 Flash

L'assistant utilise Groq en premier, puis Gemini 2.5 Flash si Groq atteint son quota, refuse la clé ou devient indisponible, puis Cloudflare Workers AI si le binding `AI` est actif. Configure les Secrets Cloudflare `GROQ_API_KEY` et `GEMINI_API_KEY` (ou `GEMINI_API_KEYS`, plusieurs clés séparées par ligne, virgule ou point-virgule). Le modèle de secours est `gemini-2.5-flash` par défaut ; `GEMINI_FALLBACK_MODEL` permet de le remplacer. Ne mets jamais ces clés dans le dépôt.

Test de régression local : `node scripts/test-ai-groq-gemini-fallback.mjs`.
