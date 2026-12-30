# MSDN AI GROWTH

Plateforme privée de MS DIGITAL NETWORK : création de formations avec l'IA, contenus et diffusion
automatique sur Telegram. Accès réservé au compte Fondateur.

- Mise en ligne et secrets : `deploy/LISEZMOI_DEPLOIEMENT.md`
- Règles du projet : `AGENTS.md`
- Tests : `bunx vitest run`


IA : le Worker sélectionne `AI_PROVIDER=groq` par défaut pour Groq en priorité. Les connexions API configurées dans Growth → Paramètres → Fournisseurs IA & clés API alimentent le routeur partagé ; les variables `GROQ_API_KEY`, `GEMINI_API_KEY` et `GEMINI_API_KEYS` restent compatibles comme secours historique. La synthèse vocale des leçons utilise également les connexions Gemini du coffre. Détails et commandes dans `deploy/LISEZMOI_DEPLOIEMENT.md`.
