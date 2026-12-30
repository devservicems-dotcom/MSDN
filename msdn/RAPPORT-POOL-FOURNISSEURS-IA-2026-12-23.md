# Rapport — Ajout du pool multi-clés et multi-fournisseurs IA MSDN

Date : 23 décembre 2026

## Résumé

Ajout d'un gestionnaire central dans les paramètres de MSDN Founder Center permettant au fondateur principal d'enregistrer plusieurs clés API par fournisseur et plusieurs fournisseurs. Les connexions sont essayées séquentiellement selon l'ordre affiché dans l'application, et non en parallèle.

## Modifications intégrées

### Gestion depuis l'application

- Nouvelle section **Paramètres → Fournisseurs IA & clés API** dans Founder Center.
- Ajout de connexions multiples pour un même fournisseur (notamment plusieurs clés Gemini ou Groq).
- Ajout de fournisseurs différents : Groq, Gemini, OpenRouter, OpenAI, Anthropic, xAI/Grok, Mistral, DeepSeek, NVIDIA NIM, Hugging Face et Lovable AI Gateway.
- Test de clé avant enregistrement, activation/désactivation, test après enregistrement, suppression et déplacement dans l'ordre de priorité.
- Les clés sont chiffrées avec AES-GCM dans Firebase Realtime Database. L'interface ne reçoit que le nom, le fournisseur, le modèle et les quatre derniers caractères de la clé.
- Endpoint réservé au fondateur principal avec validation du jeton Firebase et contrôle du `FOUNDER_UID`.

### Routeur partagé

- Routeur serveur qui parcourt les connexions actives dans l'ordre exact de Paramètres.
- En cas de quota, clé refusée, erreur temporaire ou problème réseau, passage à la prochaine connexion.
- Plusieurs clés du même fournisseur sont essayées avant le fournisseur suivant si leur ordre est défini ainsi.
- Les connexions enregistrées dans Paramètres sont prioritaires ; les anciennes variables API restent disponibles comme compatibilité et secours final.
- Le prochain appel repart du début de la liste afin de retenter le fournisseur prioritaire après une éventuelle remise à zéro de quota.

### Applications raccordées

- Founder Center et MS Members : routeur de texte partagé.
- Studio IA Membres : rotation sur l'ensemble des clés Gemini pour les opérations médias compatibles avec Gemini Interactions.
- MSDN Growth AI : lecture du coffre chiffré central et routeur multi-fournisseurs pour le texte.
- MS CHOP : lecture du coffre chiffré central et bascule des tâches textuelles.
- MSDN AI Manager : délégation au routeur sécurisé du Founder Center via la liaison `FOUNDER`. Le contexte d'instruction du Manager est conservé dans la requête déléguée.
- MS Agent Studio : son centre de connexions personnelles existant est conservé, séparé des clés globales du fondateur.

### Documentation

Ajout du fichier `rapports/GUIDE-POOL-FOURNISSEURS-IA-DANS-PARAMETRES-2026-12-23.md` avec l'emplacement UI, le comportement du basculement et les secrets d'infrastructure nécessaires.

## Sécurité

- Les API keys fournisseurs ne sont pas renvoyées au navigateur après leur sauvegarde.
- Les entrées sont stockées chiffrées dans `msdn/v3/secrets/ai-provider-pool`.
- L'interface de gestion est réservée au fondateur principal.
- `SETTINGS_ENCRYPTION_KEY` (ou son alias compatible `SECRETS_ENCRYPTION_KEY`) reste un secret d'infrastructure nécessaire pour le chiffrement ; ce n'est pas une clé fournisseur. La même valeur doit être configurée sur `msdn-fondateur`, `msdn-membres`, `msdn-ai-growth` et `ms-chop`.
- Le compte de service et l'URL Firebase doivent pointer vers la même Realtime Database sur chacun des Workers consommateurs.

## Tests effectués

- `node --check` passé pour les fichiers JavaScript modifiés, dont le panneau Paramètres, le gestionnaire serveur, le routeur partagé, les modules Gemini, le Worker Founder, l'assistant Fondateur et AI Manager.
- Analyse syntaxique TypeScript de Growth AI et MS CHOP passée via l'API du compilateur TypeScript.
- Test automatisé simulé de bascule séquentielle passé : les deux clés Groq retournent HTTP 429, les deux clés Gemini retournent HTTP 429, puis la clé OpenAI fournit une réponse. Le test confirme l'ordre exact de cinq appels.
- Test de non-régression Groq/Gemini du Founder Center passé dans l'environnement de vérification.
- Test d'intégration statique UI/coffre/routeurs/application passé.
- Tests Studio IA Fondateur, régression UI Fondateur, paramètres de landing et smoke test Founder Center passés.
- Audit d'intégrité Founder Center passé : 198 fichiers JavaScript vérifiés, imports locaux résolus, JSON valides et routes Chariow présentes.

## Limites et actions restantes

- Les dépendances de construction de l'archive ne sont pas installées. Les builds complets de Vite/Vitest et les tests dépendant de `firebase-admin` ne peuvent donc pas être tous exécutés ici. Un petit stub local de `firebase-admin` a uniquement servi à exécuter les tests unitaires ; il n'est pas inclus dans le ZIP final.
- Aucune véritable clé API fournisseur ni aucun accès au Firebase de production n'a été fourni dans cette conversation. Les tests de quotas et de secours sont simulés ; les clés réelles doivent être ajoutées et testées depuis Paramètres.
- Aucun Worker n'a été déployé sur Cloudflare depuis cette session.
- Le fallback entre fournisseurs différents concerne les tâches textuelles. Les opérations médias spécialisées qui utilisent Gemini Interactions essaient toutes les clés Gemini, mais ne peuvent pas utiliser automatiquement des API purement textuelles telles que Groq ou OpenAI.
- La configuration Firebase et `SETTINGS_ENCRYPTION_KEY` doit être vérifiée sur les quatre Workers consommateurs avant production ; sans cela, les pages peuvent afficher que le coffre n'est pas prêt et les autres Workers ne peuvent pas déchiffrer les clés.

## Fichiers importants ajoutés/modifiés

- `security/msdn-project/founder/server/settings-ai-providers.js`
- `security/msdn-project/founder/public/fondateur/assets/js/app.js`
- `security/msdn-project/founder/src/worker.js`
- `security/msdn-project/member/server/_ai-provider-pool.js`
- `security/msdn-project/member/server/_text-provider-router.js`
- `security/msdn-project/member/server/_gemini.js`
- `security/msdn-project/founder/server/_gemini.js`
- `security/msdn-project/founder/server/ai-assistant.js`
- `security/msdn-project/growth-app/MSDN_AI_GROWTH/src/lib/growth/fire.server.ts`
- `security/msdn-project/growth-app/MSDN_AI_GROWTH/src/lib/growth/ai.server.ts`
- `shop/MS_DIGITAL_SHOP/src/lib/ai-providers.server.ts`
- `security/msdn-project/msdn-ai-manager/worker.js`
- `security/msdn-project/founder/scripts/test-ai-provider-pool.mjs`
- `rapports/GUIDE-POOL-FOURNISSEURS-IA-DANS-PARAMETRES-2026-12-23.md`
