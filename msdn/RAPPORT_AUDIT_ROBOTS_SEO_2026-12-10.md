# Audit et correction du robots.txt — 10 décembre 2026

Le `robots.txt` racine permet déjà l’exploration des URL publiques examinées. La correction publiée ajoute seulement le blocage de `/shop/admin`, une route privée déjà interdite dans le robots de la boutique. Après déploiement, les 15 URL des deux sitemaps répondent 200, chacune avec une canonical concordante, sans `noindex` ni en-tête `X-Robots-Tag` [1] [2] [3].

## Constat avant correction

Le fichier servi à `https://msdigitalnetwork.site/robots.txt` autorisait `/` pour `*` et pour le groupe explicite comprenant Googlebot. Il interdisait `/fn/`, `/api/` et `/shop/api/`. Ces préfixes ne correspondent à aucune URL des deux sitemaps contrôlés [1] [2] [3].

Le fichier `https://msdigitalnetwork.site/shop/robots.txt` interdisait déjà `/shop/admin` et `/shop/api/`. La règle `/shop/admin` manquait toutefois dans le robots.txt racine. La route `/shop/admin` répond actuellement 404; la règle reste en place pour protéger cette route si elle est activée à l’avenir [4].

La sitemap racine contient 13 URL : accueil, présentation, Conseils et ses trois articles, Actualités, Aide, Applications et quatre articles d’Actualités publiés. La sitemap boutique contient `/shop/` et `/shop/catalogue`. Toutes les URL des deux listes répondent 200 sous l’agent Googlebot. Les 15 canoniques correspondent exactement aux URL listées. Aucune ne porte `noindex` ou `X-Robots-Tag` [2] [3] [5] [6] [7] [8] [9] [10].

À propos, Aide et Applications n’ont pas de meta robots explicite et aucun en-tête `X-Robots-Tag`; elles ne sont donc pas exclues de l’indexation [6] [7] [8].

Les pages `/utilisateur/`, `/utilisateur/paiement.html` et `/fondateur/` répondent 200 avec `noindex,nofollow` et sont absentes des sitemaps. Les mentions légales, la politique de confidentialité et les CGU répondent aussi 200 avec `noindex,nofollow`; elles restent hors sitemap conformément à la relecture juridique documentée dans le code [11] [12] [13] [14]. Ces directives empêchent leur indexation, mais ne remplacent pas l’authentification des données personnelles.

La page de partage produit `/produit` conserve `noindex,follow` et n’est pas dans le sitemap. Le catalogue public `/shop/catalogue`, lui, reste indexable. Aucun mécanisme de pages produit individuelles n’a été ajouté dans cette correction [10].

## Correction publiée

Le Worker racine interdit maintenant `/shop/admin` en plus des trois préfixes déjà bloqués. La règle apparaît dans les groupes `User-agent: *` et Googlebot, et dans la copie statique `public/robots.txt`. Les connexions Membres et Fondateur restent crawlables afin que les moteurs puissent lire leur meta `noindex`; aucun écran personnel n’a été ajouté aux sitemaps.

Fichiers modifiés :

- `security/msdn-project/member/src/seo.js` — règle privée du robots généré par le Worker.
- `security/msdn-project/member/public/robots.txt` — copie statique synchronisée.
- `security/msdn-project/member/scripts/test-seo.mjs` — assertion de la règle `/shop/admin`.
- `security/msdn-project/member/scripts/test-seo-2027.mjs` — assertion de la règle `/shop/admin`.

Aucun code d’authentification, de paiement, de base de données ou de fonctionnalité métier n’a été modifié.

## Vérifications après publication

Les tests `node scripts/test-seo.mjs` et `node scripts/test-seo-2027.mjs` sont réussis. `npm run build` et `npx wrangler deploy --dry-run` sont également réussis. Le Worker `msdn-membres` a été publié le 10 décembre 2026 sous la version Cloudflare `10f6e98d-a8b5-4751-953d-b0c91b026d7d`. Wrangler a conservé les bindings D1, R2 et Assets, ainsi que les variables existantes grâce à `keep_vars = true`.

Après publication, `/robots.txt`, `/sitemap.xml` et `/shop/sitemap.xml` répondent 200. La règle `/shop/admin` est visible dans le robots racine. Les 15 URL de sitemap répondent 200; les 15 canoniques correspondent; aucune ne porte de `noindex` ni `X-Robots-Tag`. Trois pages indexables — À propos, Aide et Applications — n’ont pas de meta robots explicite, sans directive d’exclusion.

Googlebot peut charger les 22 ressources CSS et JavaScript de première partie relevées sur l’accueil, À propos, Applications et la boutique; elles répondent toutes 200. Le HTML initial de l’accueil, d’un article d’Actualités et du catalogue contient un titre et un contenu de page. Une URL de contrôle inexistante répond 404. Les requêtes HTTP de l’accueil et de `/robots.txt` redirigent en 301 vers HTTPS.

Le DNS de `www.msdigitalnetwork.site` ne répond pas au contrôle; sa redirection ne peut donc pas être vérifiée. Aucun enregistrement DNS n’a été modifié.

## Interprétation du signal Search Console

Aucune URL publique actuellement listée dans les sitemaps n’est bloquée par les règles du robots racine. Les seuls préfixes bloqués sont `/fn/`, `/api/`, `/shop/api/` et `/shop/admin`, qui correspondent aux interfaces techniques ou privées. L’URL précise signalée par Search Console n’était pas jointe à la demande. Si l’alerte persiste, il faudra comparer l’URL affichée dans Search Console à ces préfixes pour distinguer une route privée attendue d’une page publique qui ne figure pas dans les sitemaps.

L’indexation effective et le classement restent décidés par Google. Les pages institutionnelles légales resteront exclues de l’index jusqu’à la fin de leur relecture juridique documentée.

## Références

[1]: https://msdigitalnetwork.site/robots.txt "Robots.txt racine en production"
[2]: https://msdigitalnetwork.site/sitemap.xml "Sitemap racine en production"
[3]: https://msdigitalnetwork.site/shop/sitemap.xml "Sitemap de la boutique en production"
[4]: https://msdigitalnetwork.site/shop/robots.txt "Robots de la boutique en production"
[5]: https://msdigitalnetwork.site/ "Accueil MS Digital Network"
[6]: https://msdigitalnetwork.site/about.html "Présentation MS Digital Network"
[7]: https://msdigitalnetwork.site/help.html "Aide MS Digital Network"
[8]: https://msdigitalnetwork.site/applications/ "Applications MS Digital Network"
[9]: https://msdigitalnetwork.site/actualites/comment-les-etudiants-peuvent-lancer-leur-premiere-entreprise-guide-pratiqu-6e633 "Article publié dans Actualités"
[10]: https://msdigitalnetwork.site/shop/catalogue "Catalogue MS CHOP"
[11]: https://msdigitalnetwork.site/utilisateur/ "Espace utilisateur"
[12]: https://msdigitalnetwork.site/legal.html "Mentions légales"
[13]: https://msdigitalnetwork.site/privacy.html "Politique de confidentialité"
[14]: https://msdigitalnetwork.site/terms.html "Conditions générales d’utilisation"