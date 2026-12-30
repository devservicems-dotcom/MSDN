# MS DIGITAL NETWORK — corrections du 25 décembre 2026

## Périmètre traité dans les sources

Cette livraison applique les corrections réalisables directement dans le code fourni et conserve l'archive complète des huit Workers et de MS CHOP.

### MS CHOP : accès public et achat invité

- Les boutiques et les produits du catalogue Marketplace (`msdn/v3/publicMarketplace`) sont lisibles sans session Firebase dans les trois copies des règles (Membres, Fondateur et MS CHOP). Les permissions d'écriture restent protégées par authentification et règles vendeur.
- Le catalogue public MS CHOP récupère également les e-books publiés dans `msdn/v3/publicEbooks` au moyen d'une route serveur utilisant Firebase Admin SDK.
- Cette route renvoie une liste blanche de métadonnées publiques (titre, description, couverture, prix, vendeur, catégorie et statut). Elle ne renvoie pas les champs `fileUrl` ou `url` : les PDF payants restent privés.
- Les visiteurs peuvent ajouter au panier uniquement des e-books pour un achat invité. Le formulaire exige une adresse e-mail de réception et utilise une session Firebase anonyme temporaire pour autoriser le paiement et rattacher la commande. Les produits physiques et services ne sont pas rendus achetables en mode invité.

### QR et interface MS CHOP

- Le QR reste compact dans l'interface mobile (176 × 176 pixels dans un conteneur de 192 pixels).
- Le téléchargement génère une carte PNG blanche de 480 × 540 pixels comprenant le nom de la boutique/du produit, le QR centré (320 × 320) et le lien. Il ne capture plus l'écran complet.
- Les liens d'accès à l'interface livreur ont été retirés des menus, réglages de navigation et pied de page MS CHOP. L'application Delivery et son chemin technique ne sont pas supprimés.
- La page de présentation affiche les repères « Gratuit », « Toute l'Afrique », « Paiement protégé » et « E-books sans compte ».

### Interfaces IA et vidéo de présentation

- Suppression de la rangée de raccourcis emoji dans l'assistant MS CHOP et remplacement des avatars emoji par des libellés courts (IA, Code, Texte, Image, Audio, Vidéo) dans Agent Studio.
- Mise à jour du texte d'instruction de génération d'avatar afin de demander un libellé sans emoji.
- Suppression des pistes de sous-titres automatiques ajoutées avec `track default` dans les vidéos de présentation Shop, Membres et Agent Studio. Les éventuels textes déjà incrustés dans le fichier vidéo source ne sont pas retirés par cette modification.

### MSDN Delivery : contrôle d'identité des livreurs

- Ajout du parcours de téléversement du recto et verso de la pièce d'identité, d'un selfie avec la pièce, et du permis si le livreur utilise un véhicule motorisé.
- Vérification du type MIME et des signatures binaires JPEG/PNG/WebP, avec limite de 2 Mo par justificatif après compression.
- Les documents sont enregistrés dans le bucket R2 privé `msdn-delivery-evidence`, avec métadonnées de contrôle dans Firebase. Ils ne sont pas servis par un chemin public.
- Le téléchargement des justificatifs est réservé au Fondateur principal et renvoie des en-têtes `private, no-store`.
- L'API bloque l'approbation du livreur si les justificatifs obligatoires ou leur fichier R2 sont absents. Le Fondateur dispose d'une prévisualisation privée des pièces.

### SEO / sitemap

- Mise à jour des règles `robots.txt` pour protéger les zones privées et laisser accessibles les pages publiques Shop et livreurs.
- Ajout du sitemap Shop et ajout de l'URL `/shop/` au sitemap Membres.
- Catalogue public SSR enrichi avec les annonces Marketplace et les métadonnées des e-books publics.
- Mise à jour du texte d'accueil concernant la gratuité panafricaine, le Pass facultatif et la possibilité de consulter la boutique sans inscription.

## Fonctionnalités existantes conservées

- Les avis produit MS CHOP déjà présents ne sont accessibles qu'aux acheteurs ayant une bibliothèque/entitlement actif.
- Le parcours de litige Delivery et le formulaire de signalement de boutique/produit sont conservés.
- Les règles de séquestre existantes (3 jours numérique / 7 jours physique, avec confirmation de réception) sont conservées.
- Le contrôle TOTP/Authenticator des retraits existe déjà dans le projet et le test du module membre a réussi.

## Limites restantes : ne pas considérer comme terminées

Les points suivants du cahier des charges ne sont pas complètement réalisés par cette livraison :

1. **Profil public des livreurs et notation après livraison** : il manque encore une vraie page publique par livreur, les avis détaillés buyer/seller après chaque livraison, la moyenne sur 5 étoiles, le nombre de livraisons et le taux de réussite.
2. **Vérification de l’adresse e-mail des livreurs par code Gmail** : mise à jour effectuée pour réutiliser Gmail OAuth existant ; aucun fournisseur SMS externe n’est requis.
3. **Réputation globale de boutique** : les avis produits existent, mais l'agrégat vendeur/boutique, le total des ventes réussies et le délai moyen d'expédition ne sont pas encore réunis sur la fiche publique.
4. **Suspension et remboursement automatiques après signalements/non-livraison** : les outils de signalement et litige sont présents, mais la politique complète d'automatisation et de remboursement n'a pas été implémentée ici.
5. **Vérification du titulaire Mobile Money** : aucun service de vérification du nom du titulaire n'est connecté dans le projet reçu.
6. **WhatsApp Support officiel** : le numéro officiel doit être fourni avant d'être publié dans les pieds de page.
7. **Photo réelle du Fondateur** : aucun fichier photo confirmé n'a été fourni pour la page d'accueil ; ne pas utiliser une image générée ou supposer qu'une image représente le Fondateur.
8. **Réglages Cloudflare anti-robot** : l'autorisation des Verified Bots et la désactivation du mode Under Attack demandent une intervention dans le tableau de bord Cloudflare.
9. **Google Search Console** : le sitemap est préparé, mais son envoi et la demande d'indexation doivent être exécutés dans la propriété Search Console du propriétaire.

## Actions indispensables avant mise en production

1. Dans Firebase Console, ouvrir **Authentication → Sign-in method** et activer le fournisseur **Anonymous**. Sans cela, les visiteurs verront les fiches publiques, mais le paiement invité échouera.
2. Publier les règles Realtime Database mises à jour à partir de `security/msdn-project/member/database.rules.json` (les copies Fondateur et Shop sont synchronisées).
3. Vérifier dans Cloudflare R2 que le bucket `msdn-delivery-evidence` existe bien et que le Worker Membres possède le binding `MSDN_DELIVERY_BUCKET` déclaré dans `security/msdn-project/member/wrangler.toml`.
4. Construire et déployer les Workers Membres, Fondateur et MS CHOP ainsi que leurs assets statiques. Cette livraison ne s'est pas connectée aux comptes Cloudflare ou Firebase et n'a donc pas effectué de déploiement distant.
5. Faire un test de bout en bout en navigation privée : parcourir les boutiques, sélectionner un e-book, entrer une adresse e-mail, effectuer un paiement réel contrôlé et confirmer que la livraison du fichier est liée à la commande payée.
6. Dans Cloudflare, contrôler les paramètres Verified Bots / Under Attack et limiter les CAPTCHA aux actions sensibles.
7. Dans Google Search Console, envoyer le sitemap et demander l'indexation des pages publiques.

## Vérifications exécutées dans cette livraison

- 18 tests statiques Node ciblés : réussis (catalogue public, achat invité, QR, KYC privé, règles, SEO, flux Delivery, TOTP et autres régressions Shop).
- Syntaxe JavaScript : contrôlée avec `node --check` sur les fichiers JavaScript modifiés.
- Syntaxe TypeScript/TSX : transpilation syntaxique réussie sur 17 fichiers modifiés. Ce contrôle n'est pas un type-check complet.
- JSON Firebase : les trois fichiers de règles se parsèrent correctement.
- XML : les deux sitemaps se parsèrent correctement.
- `npm run build` MS CHOP n'a pas pu être exécuté : les dépendances ne sont pas installées dans cet environnement (`vite: not found`). Les tests Vitest et la compilation de production n'ont donc pas été exécutés.

**Statut :** corrections de code préparées dans les sources et regroupées dans le ZIP. Déploiement distant et validation réelle des paiements/notifications non effectués.

---

## Complément du 25 décembre : profils publics, avis et réputation

Voir `RAPPORT_COMPLEMENT_PROFILS_LIVREURS_REPUTATION_2026-12-25.md` pour le détail des routes, contrôles, agrégats, fichiers modifiés et limites de configuration.

Les profils publics de livreurs, avis après livraison, OTP e-mail Gmail et agrégat de réputation boutique ont été ajoutés dans les sources après la première archive. La connexion Gmail OAuth existante doit rester valide ; le déploiement sur Cloudflare et le test réel de réception doivent être exécutés par le propriétaire.
