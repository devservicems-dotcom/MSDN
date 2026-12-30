# Audit SEO complet de MS Digital Network

Date : 9 décembre 2026

## Résultat vérifiable

Le domaine canonique `https://msdigitalnetwork.site/` est techniquement accessible. Les pages publiques principales renvoient HTTP 200. Une route inexistante contrôlée renvoie HTTP 404, ce qui évite un soft-404.

Le site dispose déjà d’une base SEO solide : HTML initial riche sur l’accueil et les pages Conseils, titres et descriptions spécifiques, URL canoniques, Open Graph, Twitter Cards, JSON-LD, `robots.txt`, sitemaps séparés et résumé `llms.txt`. Les robots de recherche et plusieurs robots d’assistants IA sont autorisés sur les pages publiques. Les chemins API et fonctions internes sont bloqués.

La faiblesse principale concernait `/shop/`. Avant correction, la page envoyait ses métadonnées mais aucun H1 ni contenu éditorial dans le HTML initial, car la route désactivait le SSR. Un crawler qui ne rendait pas JavaScript comprenait donc moins bien la Boutique.

## Corrections appliquées dans le code

### Page d’accueil MS CHOP

La route `shop/MS_DIGITAL_SHOP/src/routes/index.tsx` n’utilise plus `ssr: false`. Elle envoie maintenant une présentation HTML indexable contenant :

- un H1 « Marketplace digitale au Niger et en Afrique » ;
- une description des e-books, formations, services et produits ;
- un lien HTML vers `/shop/catalogue` ;
- un lien vers l’espace Membres ;
- trois sections sémantiques sur les ressources, les offres et le paiement protégé.

L’application interactive `ShopApp` reste chargée côté navigateur après hydratation. Firebase Auth, le panier, les données vendeurs et toutes les fonctions existantes sont conservés.

### Cohérence des assistants IA

Le fichier `security/msdn-project/member/public/llms.txt` utilise maintenant l’URL canonique `/actualites` au lieu de `/actualites/`, conformément à la route et au sitemap publiés.

### Rubriques publiques déjà préparées

Les pages suivantes disposent déjà d’un HTML initial, d’un titre, d’une description et d’une URL canonique adaptés à leur sujet : accueil, À propos, Aide, Conseils, articles Conseils, Actualités, Applications, Catalogue MS CHOP et pages de contenu publiées. Les pages privées et les pages juridiques non finalisées restent exclues de l’indexation selon la configuration existante.

## Contrôles réalisés

Les fichiers `robots.txt` et `sitemap.xml` répondent HTTP 200. Le sitemap principal annonce les pages publiques du domaine canonique. Le sitemap Boutique annonce `/shop/` et `/shop/catalogue`. Le résumé `llms.txt` répond HTTP 200.

Les réponses brutes contrôlées après déploiement sont les suivantes :

- `/` : HTTP 200, un H1, douze H2 ;
- `/shop/` : HTTP 200, un H1, trois H2 ;
- `/shop/catalogue` : HTTP 200, un H1, trois H2 ;
- `/conseils/` : HTTP 200, un H1 et quatre H2 ;
- `/actualites` : HTTP 200, un H1 et quatre H2 ;
- route inconnue de contrôle : HTTP 404 ;
- `robots.txt`, `sitemap.xml` et `llms.txt` : HTTP 200.

Les tests existants SEO Membres sont réussis. Le nouveau test statique `shop/MS_DIGITAL_SHOP/scripts/test-seo-shell.mjs` vérifie que la page Boutique ne désactive plus le SSR et contient le H1, le lien catalogue et le JSON-LD. Les 118 tests unitaires Boutique et le build Cloudflare sont réussis.

## Performance et Core Web Vitals

Une mesure Lighthouse mobile synthétique a été exécutée après publication. Elle donne pour `/shop/` un score de performance de 0,93, un FCP de 1,6 s, un LCP de 1,6 s, un TBT de 290 ms, un CLS de 0 et un Speed Index de 2,8 s. Cette mesure dépend du réseau et de la machine de test.

Google recommande de viser un LCP inférieur à 2,5 s, un INP inférieur à 200 ms et un CLS inférieur à 0,1 [3]. Les chiffres Lighthouse ne sont pas les données terrain Chrome de vos visiteurs. Le rapport Core Web Vitals de Search Console reste la source à suivre après accumulation de trafic réel.

Le bundle JavaScript de la Boutique reste volumineux. Le build signale des chunks supérieurs à 500 kB. La prochaine optimisation technique consiste à découper les vues privées et les panneaux d’administration avec `import()` dynamique. Cette tâche peut réduire le JavaScript initial sans supprimer de fonctionnalité.

## Données structurées et compréhension du site

L’accueil et MS CHOP utilisent du JSON-LD `Organization`, `WebSite`, `FAQPage` et `OnlineStore` lorsque le type correspond au contenu visible. Les articles utilisent `Article` et `BreadcrumbList`. Les données décrivent du contenu réellement visible, ce qui respecte la recommandation Google de ne pas baliser des informations absentes de la page [2].

Le balisage aide les moteurs à comprendre une page. Il ne garantit pas un résultat enrichi ni une première position. Google recommande de valider les données avec le Rich Results Test et de suivre les rapports de résultats enrichis après publication [2].

## Google Search Console

Les pages indexées, non indexées, exclues, les impressions, les clics, le CTR et les requêtes ne sont pas vérifiables depuis l’environnement de développement utilisé pour cet audit. Aucun accès propriétaire à Google Search Console n’a été fourni. Aucune page n’est donc déclarée « indexée » dans ce rapport.

Actions à effectuer dans Search Console :

1. Vérifier la propriété de `msdigitalnetwork.site`, de préférence par propriété de domaine DNS.
2. Soumettre `https://msdigitalnetwork.site/sitemap.xml`.
3. Contrôler la découverte du sitemap Boutique référencé par `robots.txt` : `https://msdigitalnetwork.site/shop/sitemap.xml`.
4. Inspecter séparément `/`, `/shop/`, `/shop/catalogue`, `/conseils/` et les trois articles Conseils.
5. Demander l’indexation seulement après vérification de la version canonique affichée par l’outil.
6. Examiner les rapports Pages, Sitemaps, Core Web Vitals, HTTPS, Ergonomie mobile et Actions manuelles.
7. Surveiller les exclusions « Explorée, actuellement non indexée » et « Détectée, actuellement non indexée ».
8. Vérifier que les pages privées et juridiques non finalisées n’apparaissent pas comme pages indexables prioritaires.

La présence dans un sitemap ou l’absence d’erreur HTTP ne prouve pas l’indexation. Seule Search Console ou une vérification directe du statut de la propriété peut établir cet état.

## Bing et moteurs utilisant des index web

`robots.txt` autorise Bingbot et publie le sitemap canonique. Bing Webmaster Tools doit recevoir le domaine et les deux sitemaps. IndexNow est une option pertinente pour les articles et pages publiés ou modifiés : le protocole informe rapidement plusieurs moteurs qu’une URL a changé, sans garantir son indexation [4].

Pour l’activer, créer une clé IndexNow, déposer le fichier de clé à la racine publique, puis envoyer les URL modifiées depuis le Worker après validation éditoriale. La clé ne doit jamais être exposée dans un dépôt source non contrôlé.

## Visibilité pour les assistants IA

Le site publie `llms.txt` à la racine et `/shop/llms.txt` pour la Boutique. Ces fichiers décrivent l’identité, les services, les pages officielles, les moyens de paiement et les limites commerciales. Les pages publiques contiennent aussi du texte HTML directement lisible, des liens internes et des données structurées.

Cette combinaison aide un assistant à découvrir et à attribuer correctement les informations à MS Digital Network. Elle ne force pas une recommandation. La meilleure amélioration reste la publication régulière de contenus originaux, précis, signés et reliés depuis les pages principales.

## Positionnement éditorial recommandé

Les intentions de recherche à couvrir dans les pages publiques et les articles sont : plateforme numérique au Niger, réseau professionnel africain, formations en entrepreneuriat numérique, business en ligne au Niger, marketplace digitale avec Mobile Money, vente de produits digitaux en Afrique, affiliation MSDN, communauté d’entrepreneurs au Niger et opportunités numériques en Afrique.

Ces expressions doivent apparaître dans des phrases utiles et dans des pages qui répondent réellement à chaque intention. Il faut éviter de répéter une liste de mots-clés dans les balises ou le pied de page. Google indique que les descriptions doivent être propres à chaque page et décrire son contenu ; une suite de mots-clés est moins utile [1].

## Plan SEO sur 90 jours

### Jours 1 à 30 : mesure et fondations

Vérifier la propriété Search Console et Bing Webmaster Tools. Soumettre les sitemaps. Inspecter les pages prioritaires. Corriger les URLs exclues pour une raison technique. Mettre en place un tableau mensuel avec impressions, clics, CTR, positions moyennes, pages et requêtes.

Publier deux articles relus sur des besoins précis : lancer une activité numérique au Niger avec Mobile Money, puis vendre un produit digital en Afrique francophone. Chaque article doit avoir un auteur, une date, des exemples locaux, des liens vers MSDN et une conclusion utile.

### Jours 31 à 60 : profondeur et autorité

Publier deux autres guides sur la marketplace digitale et le fonctionnement transparent de l’affiliation. Ajouter des liens internes depuis l’accueil, les pages Conseils, MS CHOP et Applications. Obtenir des mentions éditoriales légitimes auprès d’organisations, médias, incubateurs ou communautés numériques nigériennes. Ne pas acheter de liens ni publier de pages générées sans contrôle humain.

Découper les chunks JavaScript privés de MS CHOP et mesurer à nouveau le mobile. Vérifier les images sociales, les titres, les descriptions et les canoniques avec des URLs représentatives.

### Jours 61 à 90 : amélioration selon les données

Comparer les requêtes Search Console avec les pages qui reçoivent des impressions. Améliorer les pages qui ont des impressions mais peu de clics en réécrivant leur titre et leur description. Enrichir les pages qui apparaissent sur des requêtes secondaires mais dont le contenu répond partiellement à l’intention.

Suivre les Core Web Vitals terrain. Corriger les modèles récurrents signalés sur mobile. Contrôler les articles avec données structurées dans les rapports Google. Publier un contenu de référence par mois et mettre à jour les articles qui reçoivent déjà des impressions.

## Versions déployées

Les cinq Workers ont été republiés avec `--keep-vars` :

- `ms-chop` : `cb54c7ef-b165-4f5b-8aa1-3b41c63b0a27` ;
- `msdn-membres` : `b3708e66-b0f9-4f5e-88f9-c1b499589d49` ;
- `msdn-fondateur` : `22734cf5-cfa9-4fee-8e55-7523305e607b` ;
- `msdn-founder-mcp` : `788c42d1-c403-473d-b6c2-18432d989907` ;
- `msdn-ai-manager` : `f474d060-4690-4efe-a403-c97c8d8f1a23`.

## Références

[1]: https://developers.google.com/search/docs/appearance/snippet "Google Search Central — How to write meta descriptions"
[2]: https://developers.google.com/search/docs/appearance/structured-data/intro-structured-data "Google Search Central — Introduction to structured data markup"
[3]: https://developers.google.com/search/docs/appearance/core-web-vitals "Google Search Central — Understanding Core Web Vitals and Google Search results"
[4]: https://www.indexnow.org/ "IndexNow — What is IndexNow"
