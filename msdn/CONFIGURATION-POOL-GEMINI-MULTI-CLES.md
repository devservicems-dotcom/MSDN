# Pool Gemini multi-clés MSDN

## Objectif
Un seul fournisseur logique (`Gemini 2.5 Flash`) peut utiliser plusieurs clés API Google dans un ordre déterminé. Si une clé répond par une erreur de quota (HTTP 429), clé refusée (401/403) ou indisponibilité temporaire (408/5xx), le serveur essaie la clé suivante sans demander une nouvelle action au membre. Les clés ne sont jamais envoyées au navigateur.

## Configuration Cloudflare
Dans les secrets du Worker concerné, définir `GEMINI_API_KEYS` avec les clés, dans l'ordre souhaité. Formats acceptés :

- une clé par ligne ;
- plusieurs clés séparées par des virgules ou points-virgules ;
- un tableau JSON, par exemple `[\"CLE_1\",\"CLE_2\",\"CLE_3\"]`.

`GEMINI_API_KEY` reste accepté comme clé historique et est essayé en dernier. Ne pas publier les clés dans le code, le dépôt Git, une capture d'écran ou un champ public. Utiliser de préférence des projets Google Cloud distincts : plusieurs clés d'un même projet partagent généralement les mêmes quotas de projet.

## Ordre de fonctionnement
1. Le fournisseur Groq reste prioritaire lorsqu'il est configuré comme fournisseur principal.
2. Si Groq est limité/indisponible, Gemini 2.5 Flash est appelé.
3. Gemini essaie les clés dans l'ordre configuré ; il passe à la suivante en cas de quota/erreur temporaire.
4. Si toutes les clés Gemini échouent, le routeur essaie le fournisseur de secours suivant lorsqu'il existe, sinon retourne une erreur explicite.

## Limites
Ce mécanisme est une rotation de clés d'un même fournisseur, pas une augmentation artificielle de quota. Il ne contourne pas les conditions d'utilisation Google. Les appels média spécifiques peuvent avoir leur propre chemin fournisseur et doivent être configurés séparément.
