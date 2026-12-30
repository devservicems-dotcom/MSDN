# MSDN — Rapport de la mise à jour du 5 décembre 2026

Archive complète des 5 applications : Membres, Fondateur, MS CHOP (boutique), MSDN AI Manager, Connecteur MCP Fondateur.

## 1. MS CHOP — ce qui a été réparé

**Problème : la boutique envoyait les photos vers l’ancien stockage (Firebase Storage) au lieu de Cloudinary.**
Cause trouvée : la boutique ne lisait que les variables `CLOUDINARY_*` de son propre Worker. Les applications Membres et Fondateur, elles, lisent aussi les comptes Cloudinary enregistrés dans les paramètres du Fondateur. Quand la boutique ne trouvait rien, elle basculait en silence sur Firebase Storage.

Corrections :
- La boutique lit maintenant le compte Cloudinary dans le même ordre que les autres applications : variables du Worker, puis comptes enregistrés dans les paramètres Fondateur (`src/lib/cloudinary-accounts.server.ts`).
- Le repli silencieux vers Firebase Storage est supprimé. Si Cloudinary n’est pas configuré, le vendeur voit un message clair.
- Les téléchargements de fichiers payants utilisent le même compte.

**À faire une seule fois pour que cela fonctionne en ligne** — ajouter au Worker `ms-chop` (Cloudflare → Workers → ms-chop → Paramètres → Variables et secrets) l’une des deux options :
1. `SETTINGS_ENCRYPTION_KEY` : exactement la même valeur que sur les Workers Membres et Fondateur (la boutique lira alors les comptes Cloudinary de vos paramètres) ; ou
2. `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`.
`FIREBASE_SERVICE_ACCOUNT_JSON` doit déjà être présent (il sert aux paiements).
Vérification après déploiement : ouvrir `https://msdigitalnetwork.site/shop/api/public/shop-cloud-sign` → doit afficher `{"configured":true}`.

Autres améliorations MS CHOP :
- Slogan « Achetez malin. Vendez partout. », animations d’apparition, photos qui s’animent au survol, logos de boutique avec image de secours.
- Nouveau catalogue public lisible par Google et les IA : `/shop/catalogue` (titres, descriptions, prix, données structurées), avec recherche `/shop/catalogue?q=mot` ; `/shop/?q=mot` y redirige.
- Titre, description, mots-clés, image de partage, adresse canonique, données structurées (Organisation, Site, Boutique, FAQ), `robots.txt` ouvert aux moteurs et assistants IA, `/shop/llms.txt`.
- Bloc « Toutes les applications MS Digital Network » avec boutons sur la page de présentation et dans « Mon compte » ; lien « Espace MSDN » dans le menu.
- Liens publics passés de l’adresse workers.dev au domaine officiel.

## 2. Site Membres — cahier des charges appliqué

Étape 1 — SEO technique : `robots.txt` (pages publiques ouvertes, `/fondateur`, `/utilisateur`, `/api/`, `/fn/` fermés, assistants IA autorisés), `sitemap.xml` avec priorités, redirections 301 de `www`, `http`, `*.workers.dev` et `*.netlify.app` (pages publiques seulement) vers `https://msdigitalnetwork.site`, `_redirects`, balises canonical / Open Graph / Twitter, JSON-LD Organization + WebSite (SearchAction) + FAQPage, `llms.txt`.

Étape 2 — mots-clés : titre, H1 et H2 de l’accueil avec les trois expressions demandées ; hub `/conseils/` avec 3 guides complets ; catalogue boutique rendu côté serveur.

Étape 3 — confiance : identité officielle (`legal-identity.js`, Membres et Fondateur), e-mail `support@msdigitalnetwork.site` sur les pages publiques, carte « Direction & transparence » avec encadré de vigilance, tableau comparatif Compte gratuit / Starter / VIP / Partenaire avec les tarifs réels (lus à la même source que le paiement), aperçu immédiat des piliers si le catalogue met plus de 1,5 s, barre de réassurance sous le hero et près des Pass, FAQ visible identique au JSON-LD.

Design : 4 nouvelles photos, animations d’apparition, nouvelle couche visuelle `msdn-2027.css`.
Menu de l’espace membre : entrées « Boutique MS CHOP » et « Conseils & guides ».

## 3. Fondateur, AI Manager, Connecteur MCP

Bloc « Applications MS Digital Network » avec boutons vers toutes les autres applications (bouton « Applications MSDN » sur le Centre Fondateur). Le connecteur MCP liste l’écosystème sur `/` et `/health`. Ces outils restent en `noindex`.

## 4. Choix à connaître

- **Pages CGU, Confidentialité et Mentions légales** : elles sont volontairement en `noindex` depuis la version précédente (relecture juridique en cours). Une page `noindex` ne doit pas être dans le sitemap : elles n’y figurent donc pas. Les ajouter (priorité 0.5) dans `member/src/seo.js` une fois la relecture terminée.
- **Fiches `/produit/`** : restent `noindex` (contenu chargé dans le navigateur) ; elles ne sont pas ajoutées au sitemap. Le catalogue `/shop/catalogue` joue ce rôle.
- **Tarifs** : la page d’accueil n’écrit pas de prix en dur (un prix modifié dans le Centre Fondateur se met à jour seul).
- **E-mail** : l’intérieur de l’espace membre (après connexion) garde l’adresse Gmail actuelle tant que la nouvelle adresse n’existe pas.
- **Position n°1** : personne ne peut la garantir. Tout ce qui se contrôle techniquement est en place ; le classement dépendra ensuite du contenu publié régulièrement, des liens vers le site et du temps.

## 5. Vérifications effectuées

- MS CHOP : construction réussie ; 82 tests sur 82 (dont 6 nouveaux : lecture du compte Cloudinary chiffré, catalogue public) ; contrôle de types sans erreur ; aucune nouvelle remarque du contrôle qualité.
- Membres : 99 scripts de test réussis contre 98 avant ; les 14 échecs restants existaient déjà à l’identique avant la mise à jour (tests d’anciennes versions visuelles). Nouveau test `scripts/test-seo-2027.mjs`. Worker lancé en local : `/`, `/robots.txt`, `/sitemap.xml`, `/llms.txt`, `/conseils/`, `/about.html`, `/fn/public-pass-plans` répondent 200 ; `/blog` → 301 ; `www` → 301.
- Fondateur : 34 réussis / 6 échecs, identique à avant.
- Pages contrôlées visuellement sur téléphone (390 px) et ordinateur : aucun débordement, aucune erreur de page.
- Non vérifié ici : envoi réel d’une photo vers votre compte Cloudinary, paiements réels, comportement après déploiement (les secrets Cloudflare ne sont pas dans l’archive).

## 6. À faire de votre côté

1. Créer `support@msdigitalnetwork.site` (Cloudflare Email Routing → redirection vers votre Gmail). **Important : tant que ce n’est pas fait, les e-mails envoyés à cette adresse sont perdus.**
2. Ajouter le secret Cloudinary au Worker `ms-chop` (voir section 1).
3. Déployer : dans `member`, `founder`, `founder-mcp`, `msdn-ai-manager` : `npm install` puis `npx wrangler deploy` ; dans `shop/MS_DIGITAL_SHOP` : `bun install`, `bun run build`, `npx wrangler deploy`.
4. Google Search Console et Bing Webmaster Tools : soumettre `https://msdigitalnetwork.site/sitemap.xml` et `https://msdigitalnetwork.site/shop/sitemap.xml`, puis demander l’indexation de `/`, `/shop/`, `/shop/catalogue`, `/about.html`, `/conseils/`.
5. Me donner vos liens Facebook, YouTube, TikTok et LinkedIn pour les ajouter aux données structurées (`sameAs`).
6. Urgence : la variable `CANONICAL_REDIRECT=off` sur le Worker Membres désactive les redirections de domaine.
