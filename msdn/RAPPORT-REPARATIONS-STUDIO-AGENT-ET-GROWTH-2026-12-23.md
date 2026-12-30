# Rapport — réparations MS Agent Studio et MSDN Growth AI

Date : 23 décembre 2026  
Base : `MSDN-8-WORKERS-FINAL-CATALOGUE-SERVICES-2026-12-23.zip`  
Périmètre : les huit Workers consolidés, avec corrections ciblées sur `ms-agent-studio` et `msdn-ai-growth`.

## 1. Problèmes relevés sur les captures

1. L'affichage mobile comprimait les grilles et certains titres / noms de fournisseurs se retrouvaient coupés ou renvoyés à la ligne caractère par caractère.
2. D1 renvoyait `no such column: provider_failover_enabled` quand le code récent accédait au réglage de pool, alors que la base distante n'avait pas encore appliqué la migration 0003.
3. Le test d'une connexion pouvait montrer `Connexion introuvable` quand l'élément visible dans le navigateur était obsolète ou que des modèles pointaient vers une connexion supprimée.
4. Google Gemini renvoyait `HTTP 403 PERMISSION_DENIED — Permission denied on the service`.
5. OpenRouter / Hugging Face renvoyaient des erreurs de crédit ou de quota. Une clé peut être reconnue et toutefois ne plus avoir de crédit d'inférence disponible.
6. Les outils d'image/vidéo pouvaient retenter plusieurs modèles liés à une même connexion après un refus qui condamnait toute la clé.

## 2. Réparations apportées

### MS Agent Studio

- Mise en page mobile : grilles 2, 3 et 4 colonnes forcées en une seule colonne sur téléphone ; tailles minimales des cartes et zones de texte sécurisées ; les titres des pages et le bloc « Mes connexions » ne sont plus comprimés par le bouton d'ajout.
- Réglages D1 : les pages shell, paramètres et chat ne demandent plus la nouvelle colonne dans leurs lectures générales. Le pool est lu séparément. Si la migration manque, le reste de Studio reste lisible et le réglage de pool est désactivé avec une explication de la commande à exécuter.
- Assistant Studio : `get_settings` et `update_settings` renvoient une erreur explicite et exploitable quand la colonne manque, au lieu d'un message SQLite brut.
- Test de connexion : les erreurs de lecture, connexion supprimée, secret chiffré absent, 401, 402, 403 et 429 ont des messages différenciés. Une connexion supprimée ou étrangère au compte est signalée comme telle, puis les modèles orphelins associés sont nettoyés.
- Suppression de connexion : après suppression réussie, le secret est effacé, les modèles associés sont supprimés et les références `primary_model_id` / `fallback_model_ids` des agents sont nettoyées. Les conversations et fichiers de projet ne sont pas touchés.
- Chat : au démarrage d'une mission, les anciens modèles dont la connexion n'existe plus sont filtrés et supprimés lorsqu'ils appartiennent à l'utilisateur. Le message résiduel du routeur décrit explicitement une connexion supprimée.
- Bascule fournisseur : les erreurs Google `PERMISSION_DENIED` / `SERVICE_DISABLED`, clé invalide, crédit épuisé et quota global sont classées comme erreurs de connexion et écartent cette connexion pour le reste de la mission. Une erreur propre à un modèle n'écarte que le modèle.
- Génération image / vidéo : la même classification est appliquée ; après refus d'authentification, quota global ou crédit de la connexion, les autres modèles de cette même connexion ne sont pas retentés. Le système continue avec une autre connexion compatible lorsqu'elle existe.
- Déploiement : `cf:deploy` applique les migrations D1 avant le build et le déploiement ; des commandes `cf:migrations:list` et `cf:deploy:check` sont disponibles.

### MSDN Growth AI

- La zone des fournisseurs dans Paramètres est mobile-first : noms, fournisseurs et modèles gardent une largeur lisible ; les boutons Tester / Activer / Déplacer / Supprimer se replient sur plusieurs lignes au lieu d'écraser le texte.
- Les grilles de 2, 3 ou 4 colonnes sont ramenées à une seule colonne sur téléphone.
- Le test Gemini signale plus clairement le `403 PERMISSION_DENIED` et indique de vérifier l'activation de Generative Language API et les restrictions de la clé.
- Le test de connexion reste un diagnostic de clé / API ; un test réussi de la liste de modèles ne garantit pas que le compte dispose encore de crédits d'inférence.

## 3. Comportement des erreurs fournisseur

- **Google 403 `Permission denied on the service`** : la clé / le projet n'est pas autorisé à utiliser le service. Le routeur ignore toute cette connexion pendant la mission. L'administrateur du projet Google doit activer Generative Language API et vérifier les restrictions de la clé. Le code ne peut pas activer ce service à la place du propriétaire du projet.
- **OpenRouter / Hugging Face 402 ou crédit épuisé** : le solde ou le compte fournisseur doit être vérifié auprès du fournisseur. La plateforme passe à une autre connexion autorisée ; elle ne contourne pas la facturation.
- **429 quota** : la connexion est mise de côté pour la mission, puis pourra être retentée lors d'une demande ultérieure.
- **Image / vidéo** : cette version utilise un endpoint média OpenAI-compatible. Une clé Gemini seule ne garantit pas la compatibilité avec cet endpoint. Il faut une connexion avec un modèle de génération image / vidéo réellement découvert et compatible.
- Si toutes les connexions disponibles sont invalides, sans crédit, interdites, ou incompatibles, aucune application ne peut fabriquer une réponse distante. La tâche doit rester récupérable et un fournisseur valide doit être ajouté ou rétabli.

## 4. Vérifications exécutées

- Analyse syntaxique TypeScript / TSX / JavaScript / JSX sur l'ensemble de la source de l'archive : **761 fichiers, 0 erreur de parsing**.
- `node --check` : **263 fichiers JavaScript sans erreur**.
- JSON : **37 fichiers valides**.
- TOML : **9 fichiers valides**.
- Chaîne SQL `0001_initial.sql` → `0002_fix_builtin_skill_ids.sql` → `0003_user_settings_provider_failover.sql`, appliquée sur SQLite temporaire : **réussie**, la colonne `provider_failover_enabled` est présente après la migration 0003.
- Tests directs du routeur : classification Gemini 403 / `SERVICE_DISABLED`, crédit 402, quota 429, modèle orphelin et ordre Groq clé 1 → Groq clé 2 → Gemini 2.5 Flash avec Groq comme modèle principal : **réussis**.
- Assertions de régression sur les lectures D1, le message de migration, le nettoyage des connexions et la bascule image/vidéo : **6/6 réussies**.
- Les tests unitaires Vitest et les builds Vite/Cloudflare complets n'ont pas été exécutés : les dépendances `node_modules` ne sont pas présentes dans cette archive. Aucun appel réel avec les clés API du membre et aucun déploiement Cloudflare n'ont été effectués.

## 5. Actions indispensables avant production

1. Dans le dossier `shop/MS_DIGITAL_SHOP/agent-studio`, installer les dépendances : `npm install`.
2. Appliquer la migration distante : `npm run cf:migrate`.
3. Vérifier : `npm run cf:migrations:list` et confirmer que `0003_user_settings_provider_failover.sql` est appliquée sur la base D1 associée au `database_id` de `wrangler.jsonc`.
4. Déployer : `npm run cf:deploy` (le script applique aussi les migrations avant le build).
5. Dans Google Cloud / AI Studio, activer Generative Language API pour le projet Gemini de la clé et vérifier ses restrictions.
6. Dans OpenRouter / Hugging Face, vérifier les crédits et les limites de chaque compte.
7. Ajouter au moins une connexion média compatible OpenAI avec un vrai modèle `image_gen` ou `video_gen` si l'agent doit dessiner ou produire des vidéos.
8. Après déploiement, tester sur téléphone : ajouter / tester / modifier / supprimer une connexion ; lancer un chat ; exécuter `generate_media` avec un modèle image compatible ; vérifier que l'historique de tâche est conservé en cas d'échec.

## 6. Limites connues

Ce rapport décrit les fichiers corrigés et les contrôles exécutés localement. Il ne certifie pas que les réglages Cloudflare, les API Google, les crédits OpenRouter / Hugging Face, les secrets Firebase ou les comptes réels sont valides. Ces contrôles nécessitent les accès et les clés du propriétaire du compte.
