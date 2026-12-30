# Guide après audit — Growth, fournisseurs IA et publication

## Growth — coffre Gemini/TTS

Dans Cloudflare → Worker `msdn-ai-growth` → Settings → Variables and Secrets, vérifier :
- `FIREBASE_SERVICE_ACCOUNT_JSON` : compte de service du projet Firebase MSDN ;
- `SETTINGS_ENCRYPTION_KEY` ou `SECRETS_ENCRYPTION_KEY` : même secret maître que Founder Center ;
- `FIREBASE_DATABASE_URL` si l’URL n’est pas déjà présente dans la configuration Firebase du Worker.

Ensuite ouvrir `https://msdigitalnetwork.site/growth/` → Paramètres → Fournisseurs IA & clés API. Ajouter une ou plusieurs connexions Gemini actives, tester et enregistrer. Pour la voix, le Worker utilisera ces clés dans l’ordre configuré. Les secrets historiques `GEMINI_API_KEY` et `GEMINI_API_KEYS` restent un secours facultatif.

Si Google répond `403 PERMISSION_DENIED`, ouvrir le projet Google associé à la clé, activer Generative Language API et vérifier les restrictions d’API et de projet. Une clé invalide ou interdite ne peut pas être réparée par un changement dans le code.

## Dépendances et tests

L’archive ne contient aucun `node_modules`. Installer les dépendances dans chaque projet avant build/test :
- `security/msdn-project/member` : `npm install` (inclut `firebase-admin`) ;
- `security/msdn-project/founder` : `npm install` (inclut `firebase-admin`) ;
- `security/msdn-project/growth-app/MSDN_AI_GROWTH` : `npm install` (inclut Vite/Vitest) ;
- `shop/MS_DIGITAL_SHOP` et `shop/MS_DIGITAL_SHOP/agent-studio` : `npm install`.

Puis exécuter les scripts de tests du projet concerné et ses commandes build indiquées dans son README. Ne pas supprimer ou remplacer les secrets existants lors du déploiement.

## Déploiement

Appliquer d’abord les migrations D1 et règles Firebase mentionnées par le README de chaque Worker, sauvegarder les bases existantes, puis déployer les Workers individuellement avec leur configuration Wrangler. Cette archive ne déploie rien automatiquement.
