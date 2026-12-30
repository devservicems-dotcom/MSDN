> Archive historique : ce rapport décrit la version examinée avant la migration Cloudflare du 18 décembre 2026. Il ne décrit plus l’architecture actuelle de MS AGENT STUDIO.

# Analyse des deux archives fournies

## 1. `free-claude-code-main.zip` — Free Claude Code (FCC)

- **Nature** : passerelle écrite en **Python** (projet `pyproject.toml`, `uv.lock`) qui expose une API compatible Anthropic et la traduit vers d'autres fournisseurs ; 1 216 fichiers (code, tests, e2e, smoke).
- **Licence** : **AGPL-3.0-only** (Ali Khokhar, 2026). Reprendre son code obligerait à publier tout le code du studio sous AGPL.
- **Incompatibilité technique** : du Python ne s'exécute pas dans un Worker Cloudflare.
- **Décision** : FCC sert de **référence technique**, aucun fichier n'est copié. Ce qui en a été retenu comme connaissance : les adresses de base des fournisseurs, la forme des réponses « liste de modèles », le principe de traduction entre le format Anthropic et le format OpenAI, les catégories d'erreurs (clé refusée, quota, modèle indisponible). Tout a été réécrit en TypeScript dans `src/lib/core/` (`providers.ts`, `discovery.ts`, `llm.ts`, `router.ts`).
- **Non repris** : son serveur local, sa ligne de commande, son intégration à Claude Code.

## 2. `MSDN-FOUNDER-REALTIME-MEMBERS-2026-12-15.zip` — MS DIGITAL NETWORK

- **Contenu** : 1 261 fichiers. Plusieurs Workers Cloudflare (`member`, `founder`, `founder-mcp`, `delivery`, `msdn-ai-manager`, `MSDN_AI_GROWTH`, `MS_DIGITAL_SHOP`), leurs `wrangler.toml`, les règles Firebase Realtime Database, des scripts de déploiement et de nombreux rapports.
- **Comptes membres** : Firebase Authentication, projet `ms-digital-network`, données dans Firebase Realtime Database.
- **Ce qui a été réutilisé** : uniquement l'identifiant du projet et la **clé web publique** Firebase (présente dans le code client de MSDN, publique par conception), pour permettre « Se connecter avec MS DIGITAL NETWORK ».
- **Ce qui n'a pas été touché** : aucun Worker MSDN, aucune règle Firebase, aucune route, aucune donnée de membre. Aucun secret de l'archive n'a été copié dans le studio.
- **Intégration retenue** : vérification côté serveur du jeton Firebase (signature RS256 avec les clés publiques de Google, projet, émetteur, expiration). Le studio garde ses propres comptes et une table de liaison `msdn_links`. Voir `docs/GUIDE-CONFIGURATION.md` §4.
- **Écart avec le cahier des charges** : le cahier évoque D1/R2. MSDN lui-même repose sur Firebase, et le studio sur PostgreSQL : D1/R2 ne sont pas utilisés.
- **Point d'attention** : l'archive contient des fichiers de variables et de rapports de déploiement. Ne la diffusez pas ; si elle a circulé, renouvelez les secrets MSDN qu'elle pourrait contenir. Je n'ai pas audité MSDN.
