# MSDN AI GROWTH — correctifs techniques préparés

Date : 11 décembre 2026

## Correctifs appliqués au code source

1. `src/server.ts`
   - Les réponses HTML SSR portent désormais `Cache-Control: no-store, no-cache, must-revalidate, max-age=0`, ainsi que `Pragma: no-cache` et `Expires: 0`.
   - Objectif : empêcher le navigateur ou un cache intermédiaire de conserver une ancienne coquille HTML contenant des noms de chunks JavaScript supprimés lors d'un nouveau déploiement.
   - Les réponses non HTML ne sont pas modifiées par cette règle.

2. `src/routes/__root.tsx`
   - La récupération des erreurs de modules dynamiques lit désormais les deux formats d'événement : `vite:preloadError` (`payload.error` / `detail.error`) et `unhandledrejection` (`reason`).
   - La récupération ne provoque pas une boucle de rechargement infinie : une seule tentative est autorisée sur une fenêtre de 60 secondes.
   - Les erreurs de stockage `sessionStorage` ne bloquent pas le fonctionnement de la page.

3. `deploy/DEPLOYER_MSDN_AI_GROWTH.sh`
   - Nouveau script de déploiement reproductible.
   - Installe les dépendances avec le lockfile, lance le build, vérifie la sortie Nitro `.output`, puis déploie le Worker `msdn-ai-growth`.
   - Le script s'arrête avant le déploiement si la compilation ou la sortie attendue manque.

## Contrôles réalisés dans cet environnement

- Archive V11 extraite et sources de MSDN AI GROWTH inspectées.
- Présence des routes principales vérifiée : accueil, assistant, bibliothèque, contenus, formations (liste et détail), journal, marketing, motion design, paramètres, publications et Telegram.
- Le fichier de routes généré référence bien les deux routes Formations.
- `tsc --noEmit` n'a pas pu démarrer : les dépendances du projet ne sont pas installées dans cet environnement (`vite/client` et `vitest/globals` absents).
- Bun n'est pas installé dans cet environnement ; `bun install`, `bun run build`, les tests Vitest et `wrangler deploy` n'ont donc pas pu être exécutés.
- Aucun accès réseau aux services Cloudflare, Firebase, Groq, Lovable, Cloudinary ou Telegram n'a été effectué.
- Aucun secret, identifiant ou donnée Firebase n'a été modifié.

## Étape obligatoire avant mise en production

Depuis le dossier `MSDN_AI_GROWTH`, exécuter :

```bash
bash deploy/DEPLOYER_MSDN_AI_GROWTH.sh
```

Après le déploiement, contrôler sur le Worker :
- la page d'accueil et la connexion Fondateur ;
- toutes les rubriques de l'espace privé ;
- la liste des formations puis l'ouverture d'une formation ;
- l'onglet Paramètres → Connexions ;
- les fonctions de création/édition sans lancer de publication réelle.

Ce ZIP contient les correctifs source, mais ne constitue pas une preuve que le Worker en ligne a été réparé : le build et le déploiement réels restent à exécuter et à vérifier sur Cloudflare.
