# MS AGENT STUDIO

Plateforme multi-utilisateurs de **MS DIGITAL NETWORK** pour créer des agents IA, connecter ses propres fournisseurs, ajouter des Skills et des connecteurs, gérer des projets et lancer des tâches depuis un chat.

## Architecture Cloudflare

```text
Navigateur (React + TanStack Start)
        │ session sécurisée HttpOnly
        ▼
Cloudflare Worker ───── fournisseurs IA / connecteurs / Runner
        │
        ├── D1 : comptes, sessions, agents, projets, tâches, réglages
        ├── R2 : fichiers privés et pièces jointes
        └── Cloudinary : médias explicitement rangés dans public-media/
```

- **Supabase et Lovable Cloud ne sont plus nécessaires.**
- Le schéma D1 est dans `migrations/0001_initial.sql`.
- La configuration de déploiement est `wrangler.jsonc`.
- Les secrets locaux sont dans `.dev.vars` (copier `.dev.vars.example`); les secrets de production sont enregistrés avec `wrangler secret put`.
- Les fichiers ordinaires et confidentiels restent privés dans R2. Cloudinary ne reçoit que les médias placés explicitement dans un chemin contenant `public-media/`; ces médias doivent être considérés comme publics.

## Installation et développement

Prérequis : Node.js récent, npm et un compte Cloudflare. Bun est facultatif.

```bash
npm install
cp .dev.vars.example .dev.vars
# Remplir les clés requises dans .dev.vars
npx wrangler login
npx wrangler d1 create ms-agent-studio-db
npx wrangler r2 bucket create ms-agent-studio-files
# Copier l'identifiant renvoyé par D1 dans wrangler.jsonc
npx wrangler d1 migrations apply ms-agent-studio-db --local
npm run dev
```

Pour le déploiement distant, utiliser `npm run cf:deploy` depuis le dossier `agent-studio` : la commande applique d’abord les migrations D1 distantes, construit l’application, puis déploie le Worker. Pour réparer uniquement le schéma D1 : `npm run cf:migrate`. Le guide complet est `docs/DEPLOIEMENT-CLOUDFLARE.md`.

## Documents

- `docs/PRESENTATION.md` — présentation officielle de MS AGENT STUDIO V2.
- `docs/FONCTIONS.md` — fonctions présentes et limites.
- `docs/GUIDE-CONFIGURATION.md` — secrets et configuration initiale.
- `docs/DEPLOIEMENT-CLOUDFLARE.md` — D1, R2, domaine, secrets et publication.
- `docs/DEPLOIEMENT-ANDROID.md` — utilisation depuis Android / Termux.
- `docs/ROUTAGE-AUTOMATIQUE.md` — sélection et bascule de modèles, dont le secours Groq → Gemini 2.5 Flash en mode automatique.
- `docs/RAPPORT-TESTS.md` — contrôles effectivement réalisés sur cette migration.
- `docs/CONNECTER-TERMUX-ET-TERMINAL.md` — guide complet pour héberger le Runner, utiliser Docker, connecter Termux/SSH et créer le tunnel HTTPS.
- `runner/README.md` — démarrage rapide du service terminal, navigateur de capture et FFmpeg.

## Sécurité et coûts

Chaque utilisateur connecte ses propres fournisseurs IA. Les clés sont chiffrées côté serveur. Le mode « gratuit uniquement » et le plafond de dépense sont des garde-fous, mais la gratuité dépend toujours des quotas et conditions des fournisseurs connectés. Les médias Cloudinary sous `public-media/` sont publics; ne jamais y placer de pièce jointe privée.


## Documentation utilisateur
- La page intégrée **Documentation** est disponible dans le menu après connexion.
- `docs/ROUTAGE-MULTI-FOURNISSEURS-ET-LOTS.md` explique le mode gratuit/mixte, le budget et les lots de six.
- `docs/GUIDE-TERMUX-A-Z.md` donne toutes les commandes Termux du téléchargement au dépannage.
- Le connecteur Android séparé est dans `public/downloads/ms-agent-studio-runner-termux.zip`.


### Pool automatique multi-fournisseurs (facultatif)

Chaque membre peut activer **Paramètres → Pool automatique multi-fournisseurs**. Lorsque l'option est active, le routeur garde le modèle principal et les secours explicitement choisis pour chaque agent, puis ajoute les modèles compatibles des autres connexions API du membre. Les connexions sont essayées séquentiellement ; une limite de quota, une clé refusée, un crédit insuffisant ou une panne temporaire entraîne le passage à la connexion suivante. Les clés restent privées par compte.

L'option est désactivée par défaut. Les agents déjà configurés en routage automatique conservent leur comportement habituel ; les agents en mode manuel ne parcourent le catalogue complet que si le membre active le pool global. Les règles « gratuit uniquement », le plafond mensuel et la limite de coût par agent restent prioritaires. La migration `0003_user_settings_provider_failover.sql` doit être appliquée avant le déploiement.
