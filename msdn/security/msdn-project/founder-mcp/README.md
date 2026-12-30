# MSDN Founder MCP VFINAL

MCP unique MSDN : outils publics en lecture seule et outils privés Fondateur.

## Endpoint
- MCP: `https://msdn-founder-mcp.msdigitalnetwork.workers.dev/mcp`
- Health: `https://msdn-founder-mcp.msdigitalnetwork.workers.dev/health`

## Outils publics
- `msdn_list_public_courses` : liste et recherche les formations publiées.
- `msdn_list_public_tasks` : liste et recherche les missions ouvertes publiées.

Ces deux outils lisent uniquement les routes publiques `/api/v1/courses` et `/api/v1/tasks` de l'espace Membres. Ils appliquent une liste blanche de champs, un plafond de 50 résultats et ne nécessitent aucun jeton. Ils ne donnent accès à aucun profil, portefeuille, message privé, paiement ou donnée personnelle.

## Authentification des outils Fondateur
Les outils `msdn_founder_*` exigent toujours un jeton Firebase ID valide du **compte Fondateur principal** :

`Authorization: Bearer <FIREBASE_ID_TOKEN>`

The gateway validates the token through the Founder Worker endpoint `/fn/mcp-auth`, which requires both the configured founder UID and an active `owner` access record. Tokens are not stored, logged, or forwarded to any third party.

Firebase ID tokens expire; obtain a fresh token when Claude reports an expired session. Do not use a member/cofounder token.

## Outils privés Fondateur (lecture seule)
- `msdn_founder_overview`: compteurs agrégés des services.
- `msdn_founder_ai_proposals`: brouillons IA en attente de validation.
- `msdn_founder_content_catalogue`: catalogues de formations, vidéos, ebooks et annonces.

Aucun outil ne permet d'accéder aux retraits, paiements, soldes, messages privés, décisions de récompense ou suspensions. Aucune écriture n'est exposée.

## Deploy
From this directory: `node ../scripts/deploy-cloudflare-api.mjs`.
