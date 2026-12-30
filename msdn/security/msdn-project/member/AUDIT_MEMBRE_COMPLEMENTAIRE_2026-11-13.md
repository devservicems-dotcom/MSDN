# Audit complémentaire de l’application membre — 13 novembre 2026

## Périmètre examiné

- Navigation membre et routage des pages dans `public/utilisateur/app.js`.
- Coquille HTML/PWA, scripts et feuilles de style chargés par `public/utilisateur/index.html`.
- Publication, affichage, expiration et suppression des statuts.
- Chemins Firebase et routes Worker associés aux publications membre.
- Suite automatisée de validation du projet membre.

Le dépôt contient 199 fichiers sous `member/`. Le projet inclut des contrôles automatisés de syntaxe JavaScript, d’imports locaux, de fichiers JSON et de régressions fonctionnelles.

## Problèmes corrigés

1. **Double affichage des publications professionnelles** : les éléments `kind: "pro_status"` apparaissaient également dans la page « Annonces » et comptaient dans la limite de trois annonces classiques. La page « Annonces » les exclut désormais ; ils restent visibles dans « Statut Pro ».
2. **Publications professionnelles non nettoyées** : elles disparaissaient de l’interface après 24 heures mais restaient dans Firebase. La tâche planifiée supprime maintenant uniquement les éléments `pro_status` expirés, sans toucher aux annonces ordinaires.
3. **Média Cloudinary orphelin après suppression manuelle** : la route retirait le statut de Firebase sans supprimer le média. Elle supprime désormais d’abord le média Cloudinary ; en cas d’échec, elle conserve le statut pour permettre une nouvelle tentative.
4. **URL média trop permissive** : la route de publication acceptait n’importe quelle URL HTTPS. Elle accepte maintenant uniquement une ressource image/vidéo Cloudinary rangée dans `msdn/statuts`, avec un type et une extension cohérents.
5. **Commentaire de durée incohérent** : une note annonçait deux heures alors que la durée réellement appliquée est de 24 heures. Le commentaire a été corrigé.
6. **Cache navigateur** : la version de `app.js` et du service worker a été renouvelée pour que les téléphones récupèrent les corrections.

## Cohérence de l’interface

- Les entrées du menu membre ont été comparées aux routes de rendu.
- Le module client ne contient pas de déclarations de fonctions nommées en double.
- Les feuilles de style existantes sont conservées : elles forment une cascade historique dont plusieurs couches portent encore des règles de mise en page utilisées par les pages membre. Leur suppression globale sans rendu visuel navigateur risquerait de casser des écrans.

## Vérification

Le nouveau test `test-member-audit-regressions.mjs` est intégré à `npm test`. Il vérifie la séparation des flux, l’expiration des statuts professionnels, le nettoyage Cloudinary, les routes et la version du cache.

**Limite du contrôle :** les tests statiques ne remplacent pas un parcours réel dans un navigateur Android pour chaque compte et chaque état Firebase. Les opérations qui dépendent des secrets Cloudflare, Firebase et Cloudinary ne sont pas simulées localement.


## Nettoyage des ressources graphiques en doublon

- La copie `public/utilisateur/logo.svg` était identique à `public/logo.svg` et aucune référence publiée ne pointait vers la copie du sous-dossier. Elle est supprimée ; l’espace membre continue d’utiliser `/logo.svg`.
- `public/icons/icon-512.png` était strictement identique à `public/favicon.png`. Les deux manifestes PWA utilisent désormais `/favicon.png` pour la taille 512×512, puis la copie supplémentaire est supprimée. Les icônes 192×192 et maskables restent inchangées.
- Le test de coquille PWA vérifie maintenant ces chemins et empêche la réapparition des deux doublons.
