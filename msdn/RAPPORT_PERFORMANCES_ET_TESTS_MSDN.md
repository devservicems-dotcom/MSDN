# Rapport de performances et de tests — MS Digital Network

**Date :** 9 décembre 2026  
**Archive source :** `DOC-20261209-WA0005.zip`  
**Domaine :** https://msdigitalnetwork.site/

## Résultat en bref

Le projet existant a été conservé. Les corrections de cette passe portent sur la canonique des espaces de connexion, leur exclusion de l’index Google, la politique de cache des assets Membres et la suppression des URL boutique en double dans le sitemap principal. Les Workers Membres et Fondateur ont été republiés avec Wrangler et `--keep-vars`.

Cette passe ne constitue pas une certification complète de toutes les opérations en production. Aucun compte membre/fondateur, paiement réel, retrait, e-mail, notification, webhook ou écriture Firebase réelle n’a été déclenché.

## Changements de code

- `security/msdn-project/member/src/worker.js` : cache longue durée des assets versionnés, cache court des fichiers statiques non versionnés, conservation des directives `private` et `no-store`, absence de cache ajouté au HTML.
- `security/msdn-project/member/src/seo.js` : retrait des blocages robots sur les écrans de connexion, tout en maintenant les blocages `/fn/`, `/api/` et `/shop/api/`; retrait de MS CHOP du sitemap principal.
- `security/msdn-project/member/public/robots.txt` et `public/sitemap.xml` : synchronisation avec les règles et la liste de pages générées.
- `security/msdn-project/member/public/utilisateur/index.html` : ajout de `noindex,nofollow` et canonique officielle.
- `security/msdn-project/founder/public/fondateur/index.html` : ajout de `noindex,nofollow` et canonique officielle.
- Tests SEO : assertions ajustées pour protéger cette règle et empêcher le retour des doublons de sitemap. Le test Open Graph vérifie maintenant l’image sur le domaine officiel.

Aucun fichier Firebase de données, identifiant UID, rôle, règle d’accès, variable ou secret de production n’a été modifié. Le contrôle de fichiers n’a trouvé aucune clé privée PEM complète, clé de paiement live ou token GitHub. Les clés Web Firebase visibles dans les configurations clientes sont des identifiants publics d’application, pas des clés de compte de service.

## Mesures de performance disponibles

Le rapport PageSpeed fourni par le propriétaire donne comme point de départ mobile : performance **82**, accessibilité **91**, bonnes pratiques **100**, SEO **100**, FCP **2,9 s**, LCP **2,9 s**, TBT **10 ms**, CLS **0,192** et Speed Index **2,9 s**.

Une nouvelle mesure PageSpeed Insights a été demandée pour mobile et ordinateur après déploiement. L’API Google a renvoyé `HTTP 429 Too Many Requests` pour les deux stratégies. Aucun score après correction n’est disponible ; les scores ci-dessus ne sont pas des résultats après déploiement.

Le cache versionné a été contrôlé sur un CSS réel après publication : HTTP `200`, `public, max-age=31536000, immutable`. Le HTML reste en revalidation/no-cache. Les pages et fichiers du sitemap principal et du sitemap boutique sont servis en XML valide.

L’inventaire local a relevé des images PNG de logo de **813 020 octets** en **1536 × 1536** dans les applications Membres, Fondateur et AI Manager, ainsi qu’une icône boutique PNG d’environ **296 Ko**. Je ne les ai pas remplacées : les usages haute résolution et les images sociales n’étaient pas tous établis dans le temps imparti. Les 153 Kio de JavaScript inutilisé, le CLS de 0,192 et les quatre animations signalées n’ont donc pas été certifiés corrigés.

## Tests réellement exécutés

- Build du Worker Membres : réussi après les modifications finales.
- Suite `npm test` Membres : réussie, code de sortie `0`, y compris les tests SEO, intégrité, CORS, sécurité de paiements, accès et interface.
- Build et suite `npm test` Fondateur : réussis, code de sortie `0`.
- Build MS CHOP : réussi.
- Tests MS CHOP : **114 tests réussis sur 114**, dans 21 fichiers.
- Simulation `wrangler deploy --dry-run --keep-vars` : réussie pour Membres, Fondateur, MS CHOP, Founder MCP et AI Manager. Les bindings D1, R2, Assets, AI et services attendus ont été détectés.
- Vérification HTTP après déploiement : accueil, boutique, espaces de connexion, `robots.txt`, les deux sitemaps et `llms.txt` répondent `200`; une route inconnue répond `404`; `/fn/health` répond `401` sans authentification.
- Toutes les 15 URL uniques des sitemaps ont été contrôlées en HTTP : statut `200`, canonique auto-référente ; les deux espaces de connexion sont `noindex,nofollow` et ne sont pas dans les sitemaps.
- Vérification après correction : 13 URL dans le sitemap principal, 2 dans le sitemap MS CHOP, 15 au total et aucun doublon.
- Vérification de fichiers : aucune clé privée PEM complète, clé de paiement live ou token GitHub détecté.

L’installation npm a signalé **29 vulnérabilités** dans les dépendances Membres/Fondateur (23 modérées, 4 élevées, 2 critiques). Je n’ai pas lancé `npm audit fix --force`, car cela pourrait casser des dépendances de production. L’installation pnpm a également signalé que 13 paquets déclarent un moteur Node `>=24.12.0`; les builds et tests ont néanmoins réussi sous Node `22.23.4` dans cet environnement. Ces alertes sont à examiner lors d’une revue de dépendances dédiée.

## Publication Wrangler

- `msdn-membres` : dernière version `863fad55-646c-499e-b42c-beb0b8b4aa6d`.
- `msdn-fondateur` : version `80f46e13-6ecd-491e-bbbb-16389d07abe6`.
- Les trois autres Workers n’ont pas été redéployés, car leur code n’a pas été modifié.
- Les déploiements ont utilisé `npx wrangler@4.172.1 deploy --keep-vars`. Les variables Cloudflare existantes ont été conservées. Aucune variable ou secret n’a été supprimé ou changé.

## Limites et actions restantes

Les cinq URL Google Search Console « Explorée, actuellement non indexée » et les cinq autres URL des catégories mentionnées n’étaient pas incluses dans les pièces. Leur cause exacte reste à déterminer à partir des URL réelles du rapport Search Console. Ce point est détaillé dans `RAPPORT_CORRECTION_INDEXATION_GOOGLE_MSDN.md`.

La PageSpeed mobile/ordinateur doit être relancée quand le quota de l’API Google le permet. Il faut ensuite réexaminer l’image LCP, les ressources bloquant le rendu, le JavaScript réellement non utilisé, le CLS, les animations et le contraste avec des données de terrain. Les tests d’interface existants ne remplacent pas une session Android réelle.

Les parcours avec comptes de production et prestataires externes restent à vérifier par le propriétaire : authentification réelle, paiements, retraits, Firebase avec rôles, e-mails, notifications, webhooks, Cloudinary et intégrations IA. Google Search Console n’a pas été consulté et aucune demande d’indexation n’a été envoyée.