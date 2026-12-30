# Guide — Pool central de fournisseurs IA dans les Paramètres MSDN

## Où gérer les clés

Tu peux ouvrir la même gestion du coffre depuis deux endroits, avec le compte du Fondateur principal :

- **MSDN Founder Center** (`/fondateur`) → **Paramètres → Fournisseurs IA & clés API**.
- **MSDN Growth AI** → **Paramètres → Fournisseurs IA & clés API** (`/app/parametres`).

Les deux écrans lisent et modifient le même coffre central chiffré. Tu n'as pas besoin de ressaisir les clés dans Growth après les avoir ajoutées dans Founder Center, et inversement. L'accès à l'API Growth est protégé côté serveur par `requireFounder` ; les comptes membres ordinaires ne peuvent ni lire ni modifier le coffre global.

## Ajouter plusieurs clés d'un fournisseur

Tu peux enregistrer plusieurs connexions pour un même fournisseur. Exemple :

1. Fournisseur : Google Gemini — Nom : `Gemini principal` — Clé API : ta première clé.
2. Fournisseur : Google Gemini — Nom : `Gemini secours 2` — Clé API : ta deuxième clé.
3. Fournisseur : Google Gemini — Nom : `Gemini secours 3` — Clé API : ta troisième clé.

Tu peux aussi ajouter plusieurs fournisseurs différents : Groq, Gemini, OpenRouter, OpenAI, Anthropic, xAI/Grok, Mistral, DeepSeek, NVIDIA NIM, Hugging Face et Lovable AI Gateway.

Chaque ajout est testé. Une clé en quota (HTTP 429) peut être conservée comme clé de secours ; elle reste dans la liste et sera réessayée lors des demandes suivantes.

## Comment fonctionne le basculement

Le système n'envoie pas la même demande à toutes les clés en parallèle. Il utilise **une connexion à la fois**, selon l'ordre affiché dans Paramètres.

Exemple d'ordre :

1. Groq — clé principale
2. Groq — clé secours
3. Gemini — clé principale
4. Gemini — clé secours
5. OpenAI — secours final

Si Groq retourne une limite, une erreur d'authentification, une indisponibilité temporaire ou une erreur réseau, le routeur essaie la prochaine connexion activée. Il essaie d'abord les autres clés du même fournisseur, puis les fournisseurs suivants dans l'ordre configuré. Le prochain appel recommence au début de la liste, afin de retenter la connexion prioritaire après une éventuelle réinitialisation du quota.

Les flèches ↑ et ↓ changent l'ordre. **Désactiver** exclut une connexion sans la supprimer. **Tester** lance une vérification. **Supprimer** retire la clé chiffrée du coffre.

## Applications raccordées au coffre partagé

- **MSDN Founder Center** : assistant et tâches textuelles du fondateur.
- **MS Members** : assistant, chat et Studio IA pour les tâches textuelles ; les clés Gemini du coffre sont aussi essayées une par une pour les fonctions média qui utilisent l'API Gemini Interactions.
- **MSDN Growth AI** : génération textuelle des formations et contenus ; gestion directe du même coffre depuis son menu Paramètres.
- **MS CHOP** : génération textuelle et aide IA de la boutique.
- **MSDN AI Manager** : transmet les demandes au Founder Center à travers la liaison Worker `FOUNDER` déjà déclarée.

**MS Agent Studio** garde son centre de connexions personnel. Chaque membre continue à gérer ses propres fournisseurs et clés dans les paramètres de son Agent Studio ; ce coffre personnel n'est pas fusionné avec les clés globales du fondateur.

## Configuration d'infrastructure obligatoire

Les clés Groq, Gemini, OpenAI et les autres fournisseurs sont saisies dans l'application, pas dans des variables Cloudflare individuelles. En revanche, le coffre a besoin d'une base Firebase et d'une clé maître de chiffrement pour lire et déchiffrer les secrets.

Vérifie que ces trois secrets sont définis sur chacun des Workers suivants :

- `msdn-fondateur`
- `msdn-membres`
- `msdn-ai-growth`
- `ms-chop`

Noms exacts :

- `FIREBASE_SERVICE_ACCOUNT_JSON` : JSON complet du compte de service Firebase autorisé à accéder à la Realtime Database.
- `FIREBASE_DATABASE_URL` : URL HTTPS de la Realtime Database du même projet Firebase.
- `SETTINGS_ENCRYPTION_KEY` ou `SECRETS_ENCRYPTION_KEY` : clé maître d'au moins 32 caractères. Le code utilise `SETTINGS_ENCRYPTION_KEY` en priorité, puis `SECRETS_ENCRYPTION_KEY` si le premier nom n'est pas défini. **Utilise exactement la même valeur sur les quatre Workers**, sinon les Workers qui consomment le coffre ne pourront pas déchiffrer les clés sauvegardées par Founder Center.

Ces valeurs se configurent dans le tableau de bord Cloudflare : **Workers & Pages → sélectionner le Worker → Settings → Variables and Secrets**. Les secrets de service Firebase et la clé maître restent côté serveur ; ne les place jamais dans le code du navigateur ni dans un dépôt public.

Le Worker `msdn-ai-manager` utilise la liaison de service `FOUNDER` vers `msdn-fondateur` ; il n'a pas besoin d'une copie des clés API des fournisseurs.

Les anciennes variables individuelles (`GROQ_API_KEY`, `GEMINI_API_KEY`, etc.) restent reconnues comme compatibilité et secours final après les entrées activées dans Paramètres. Elles ne sont plus nécessaires pour les nouvelles connexions ajoutées dans l'interface.

## Limite fonctionnelle à connaître

Le basculement entre fournisseurs différents concerne les **générations textuelles**. Les fonctions d'image, de vidéo ou d'audio qui utilisent les routes spécialisées Gemini Interactions continuent d'essayer toutes les clés Gemini disponibles, mais ne basculent pas automatiquement vers Groq ou OpenAI : ces API textuelles ne remplacent pas une API média compatible.

## Mise en production

Le ZIP contient les changements de code et ce guide, mais ne déploie pas les Workers à ta place. Après avoir ajouté/vérifié les secrets Firebase et la clé maître sur les quatre Workers, déploie chaque projet concerné depuis son dossier avec Wrangler, puis teste une génération avec une première clé volontairement indisponible ou limitée et une clé de secours valide.

Ne partage jamais une clé API dans un message ou une capture d'écran. Si une clé a déjà été exposée, révoque-la chez son fournisseur et ajoute-en une nouvelle depuis Paramètres.
