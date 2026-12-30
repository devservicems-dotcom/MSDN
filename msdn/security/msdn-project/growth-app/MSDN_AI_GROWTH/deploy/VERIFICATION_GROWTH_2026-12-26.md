# Vérification MSDN AI Growth — correctif et contrôle public

**Date :** 26 décembre 2026  
**URL de production observée :** https://msdigitalnetwork.site/growth/

## Constat initial

La page HTML publique répondait 200, mais les ressources CSS, JavaScript, favicon et manifeste échouaient en HTTP 500. Le 26 décembre 2026 à 18:57 (heure de Paris), ce comportement a été reproduit sur la page en ligne : le CSS et le JavaScript référencés par son HTML, `/growth/favicon.svg` et `/growth/manifest.webmanifest` répondaient tous `500 text/html` avec la page d’erreur générique. Sans les styles, le contenu apparaît en Times New Roman sans grille, couleurs ni espacements; sans le JavaScript, le formulaire React n’est pas hydraté et un envoi retombe sur la page de connexion.

## Corrections livrées dans les sources

- Binding Cloudflare Assets conservé sur `.output/public` sous le nom `ASSETS`.
- Retrait de `run_worker_first=true` pour permettre au routage Assets natif de servir directement les ressources statiques.
- Fallback du serveur Growth vers l’environnement Cloudflare transmis par Nitro (`__env__`) lorsque l’argument `env` est absent du renderer SSR.
- Test de régression ajouté pour le routage Assets et le cas `env` absent.
- Illustration SVG du parcours rendue aussi sur les petits écrans Android, avec une taille adaptée au mobile.
- Texte de connexion précisant que le mot de passe doit être celui du compte Fondateur configuré dans Firebase Authentication; les erreurs de fournisseur désactivé, domaine interdit et clé de configuration incorrecte donnent maintenant une indication exploitable.
- Guide de déploiement complété avec les contrôles Firebase nécessaires.

## Vérifications effectuées

- `pnpm test` : 8 fichiers de test, 35 tests réussis.
- `pnpm run build` : réussi; génération des sorties Cloudflare et duplication des assets sous `/growth` terminées.
- `npx wrangler deploy --dry-run` : réussi; Wrangler détecte les bindings D1, R2 et `ASSETS`.
- `npx wrangler deploy --keep-vars` : déploiement réussi du seul Worker `msdn-ai-growth`, version `b35d4a7a-d93c-4613-b78c-55f621e24c03`; aucune migration D1 et aucun autre Worker n’ont été exécutés ou modifiés.
- Preview Wrangler local du build final : `/growth/`, les 13 bundles JS référencés, le CSS fingerprinté, `/growth/manifest.webmanifest`, les quatre icônes PWA et `/growth/favicon.svg` sont tous HTTP 200.
- Contrôle public après déploiement avec un User-Agent Android : la page, ses 13 bundles JS, sa feuille CSS, le manifeste, les quatre icônes et le favicon répondent HTTP 200. Le service worker est également HTTP 200 et n’intercepte ni ne met en cache les requêtes.

## Limites et étapes restantes

La connexion réelle n’a pas été tentée, car aucun identifiant de Fondateur n’a été fourni. Le formulaire utilise Firebase Authentication par e-mail/mot de passe : saisir une adresse Gmail ne suffit pas si le mot de passe n’est pas celui qui a été défini pour ce compte Firebase. Si la connexion reste bloquée, vérifier que le fournisseur e-mail/mot de passe est actif, que `msdigitalnetwork.site` est autorisé et que l’utilisateur Fondateur possède l’UID ou le claim attendu. Les erreurs Firebase de fournisseur inactif, domaine interdit, mauvaise clé et identifiants invalides affichent maintenant des indications dédiées.

**Source du constat public :** https://msdigitalnetwork.site/growth/
