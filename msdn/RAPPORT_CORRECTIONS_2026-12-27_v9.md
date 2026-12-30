# Corrections du 27-12-2026 (v9)

## Corrigé
1. Web Builder : « Cannot set properties of null (setting 'hidden') » (`web-builder/public/app.js`). Déployé.
2. Web Builder en ligne : la fonction `notify` utilisait la mauvaise variable (`projectId` au lieu du paramètre). Déployé. Le code source du zip était déjà correct.
3. Fondateur : `npm run build` échouait sur `/fondateur/firebase-config.js` (`founder/src/web-builder-admin.js`). Corrigé dans le zip, non redéployé.
4. MS Agent Studio : `package.json` absent. Recréé avec `package-lock.json`.

## Déploiement
- Seul `msdn-web-builder` a été modifié en ligne (code du Worker uniquement, version 2f9522f3 ; version précédente 8a21767c).
- La version en ligne différait du zip (elle corrige les pages à la volée). Un futur `npm run deploy` depuis `web-builder/` publiera les fichiers du zip à la place : tester ensuite la connexion et la création d'un projet.

## Limites
- Membres et Fondateur connectés : non testés avec un vrai compte.
- MS Agent Studio : 134 tests sur 135 réussis ; le test restant demande un vrai navigateur.

## Ajout : guide des outils et blocage des clés secrètes (déployé, version c0495873)
- Page `/builder/guide` (`web-builder/src/lib/guide.js`).
- Une valeur ressemblant à une clé secrète est refusée en variable non secrète, et un fichier qui en contient est signalé par l'analyse (formats courants seulement : Stripe, OpenAI, Anthropic, GitHub, Supabase, AWS, clés privées).
- Les variables « Secret » restent illisibles par les sites : il n'existe pas de code serveur pour les membres.
