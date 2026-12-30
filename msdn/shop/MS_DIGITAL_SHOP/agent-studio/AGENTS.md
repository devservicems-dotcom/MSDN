# Règles techniques — MS AGENT STUDIO

- La base de production est Cloudflare D1 (`DB`) ; les fichiers privés et pièces jointes sont dans R2 (`FILES`). Les médias destinés à être publics peuvent être stockés dans Cloudinary uniquement via un chemin contenant `public-media/`.
- L'authentification utilise les sessions signées par cookie HttpOnly/Secure et enregistrées sous forme de hash dans D1. Toute route serveur doit vérifier la session avant d'accéder aux données d'un membre.
- Tout secret d'utilisateur passe par `vault.server.ts` (AES-256-GCM) et la table `secrets_vault`, jamais dans une colonne lisible, un journal, un export ou une réponse. L'accès de confiance à cette table doit rester strictement dans le code serveur et filtré par `userId`.
- Toute requête sortante vers une URL fournie par un utilisateur ou un modèle passe par `safeFetch` de `core/ssrf.ts`. Pourquoi : SSRF.
- Aucun appel de modèle hors de `RoutingSession` (`core/router.ts`), alimentée par `buildCandidates` et contrôlée par `spendGate` avant chaque appel ; la décision de bascule vient uniquement de `classifyFailure` (`core/failover.ts`). La gratuité dépend des quotas et conditions du fournisseur.
- Terminal, FFmpeg et navigateur : uniquement via le runner (`core/runner-client.ts`) ; ne jamais simuler un résultat. Un Worker Cloudflare ne peut pas exécuter des processus locaux.
- Les limites de formule sont gérées côté serveur via `core/limits.ts` et le réglage `platform_settings.billing.enabled`. Toute modification d'administration doit être vérifiée côté serveur, jamais uniquement dans l'interface.
- Ne jamais copier de code d'un projet sous licence incompatible. MSDN est intégré par vérification de jeton Firebase.
- Les routes serveur doivent valider les entrées, l'origine des requêtes mutantes et l'appartenance de chaque ressource au compte demandeur.
- Interface en français, thème sombre unique défini dans `src/styles.css`.
