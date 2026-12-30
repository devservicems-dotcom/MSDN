# Connecteur Claude MCP — MS CHOP

## Endpoint

`POST /api/public/shop-mcp?store=<identifiant-boutique>`

Transport : MCP Streamable HTTP. Envoyer la clé créée dans Centre vendeur → Connecter Claude dans l’en-tête `x-api-key`. L’endpoint exige `Content-Type: application/json`. La clé complète n’est affichée qu’une fois. Une nouvelle clé remplace l’ancienne.

## Permissions disponibles

| Permission | Opérations |
|---|---|
| `store.read` | Lire les informations de la boutique |
| `store.create` | Créer une boutique si le droit VIP ou le paiement de création est validé; création en brouillon |
| `store.update` | Modifier les informations et le statut de la boutique |
| `store.archive` | Mettre la boutique en pause après confirmation exacte |
| `products.read` | Lister les produits |
| `products.create` | Ajouter un produit, ou publier un e-book complet en un appel (`publish_ebook`, cette seule permission suffit) |
| `products.update` | Modifier un produit |
| `products.delete` | Désactiver, retirer (réversible) ou supprimer définitivement un produit; confirmation exacte requise |
| `media.upload` | Envoyer directement une image créée par Claude (`upload_media`, `imageSvg` ou `imageBase64`) pour avatar, logo, bannière et produits, ou importer images/vidéos depuis une URL HTTPS publique via Cloudinary |
| `customers.read` | Lire des indicateurs de clients pseudonymisés et un courriel masqué |
| `analytics.read` | Lire trafic/ventes et obtenir des recommandations indicatives |
| `withdrawals.request` | Créer une demande de retrait vendeur en attente |

## Outils MCP

- `create_store`, `get_store`, `update_store`, `archive_store`
- `list_products`, `create_product`, `update_product`, `deactivate_product`, `delete_product`, `purge_product`
- `get_market_insights` (lecture seule, `analytics.read`) : catalogue de la boutique, offre de la marketplace par type et catégorie, prix médians, catégories peu concurrencées, trafic. Sert à conseiller le vendeur avant toute création.
- `preview_ebook` (lecture seule, `products.read`) : aperçu d'un e-book (plan, pages, prix comparé au marché, alertes) sans rien créer.
- `publish_ebook` : Claude fournit titre, description, prix et chapitres; le serveur fabrique le PDF (couverture, sommaire, pages numérotées), l'envoie en PDF protégé (`image/authenticated`) avec contrôle de la réponse Cloudinary, génère la couverture et crée la fiche. Aucun lien ni fichier à fournir. Exige la phrase `PUBLIER CET E-BOOK` : Claude doit d'abord discuter avec le vendeur, proposer des idées, montrer l'aperçu et obtenir son accord. Le connecteur envoie aussi ces consignes à Claude à l'initialisation.
- `upload_media` : Claude envoie lui-même une image (SVG simple ou PNG/JPEG/WebP en base64, 4 Mo max), sans lien; le serveur l'héberge sur Cloudinary et l'applique à l'avatar, au logo, à la bannière ou à un produit. `create_product` et `update_product` acceptent aussi `imageSvg` / `imageBase64` + `imageMime`.
- `upload_media_from_url` (liens publics, y compris les vidéos)
- `list_customers`, `get_shop_analytics`, `get_store_recommendations`
- `request_withdrawal`

## Confirmations obligatoires

- Archivage : le nom exact de la boutique + `ARCHIVER MA BOUTIQUE`. Cela met la boutique en pause sans supprimer l’historique.
- Retrait logique produit : son titre exact + `RETIRER CE PRODUIT`. Cela préserve les commandes et historiques.
- Suppression définitive produit (`purge_product`) : son titre exact + `SUPPRIMER DEFINITIVEMENT`. Irréversible; les commandes passées gardent leur historique.
- Publication d'un e-book : `PUBLIER CET E-BOOK`, seulement après discussion et aperçu validés par le vendeur.
- Demande de retrait : `DEMANDER LE RETRAIT`. Le serveur crée une demande `pending`; aucun paiement n’est exécuté.

## Sécurité

- Clé aléatoire dédiée au vendeur; Firebase ne conserve que son hash SHA-256.
- Les droits vendeur et l’état du compte sont revérifiés côté serveur.
- Chaque outil est filtré selon les permissions de la clé; les opérations sont limitées aux ressources du propriétaire.
- Limite : 90 appels par minute et par vendeur.
- Les actions sensibles sont consignées dans `msdn/v3/shop/mcpAudit/<uid>`.
- Les médias importés passent par le compte Cloudinary configuré dans Fondateur; les secrets Cloudinary ne sont jamais transmis à Claude.
- Les clients sont pseudonymisés; aucun numéro de téléphone, adresse ou message privé n’est exposé à l’outil `list_customers`.

## Mise en service

1. Déployer la nouvelle version de MS CHOP sur Cloudflare.
2. Vérifier que Firebase Admin et la configuration Cloudinary sont disponibles dans l’environnement Shop.
3. Dans Centre vendeur, ouvrir « Connecter Claude », choisir un ensemble (Lecture seule, Produits et e-books, Vendeur complet, Tout autoriser), ajuster les cases au besoin, puis générer une nouvelle clé.
4. Remplacer l’ancienne clé dans le connecteur Claude avec l’en-tête `x-api-key`.
5. Tester d’abord avec `store.read` et `products.read`, puis ajouter les droits nécessaires un par un.

Les clés précédemment créées sans permissions sont refusées après cette mise à jour : il faut en générer une nouvelle. Le connecteur ne peut pas recevoir un fichier local (un outil MCP ne transporte pas de fichier); il importe une URL HTTPS publique. Les liens de partage Google Drive et Dropbox sont convertis automatiquement en lien direct. Les demandes de retrait ne réalisent pas les paiements.
5. Remettre la nouvelle clé dans le connecteur Claude, puis reconnecter le connecteur (ou ouvrir une nouvelle conversation) : Claude ne voit que les outils correspondant aux autorisations de la clé.


## Motion design automatique par code

Après création d'une boutique, Claude doit appeler `create_motion_design` pour un clip de présentation de 10 à 15 secondes. Après création d'un produit, il doit appeler le même outil pour un teaser produit de 8 à 12 secondes. L'outil enregistre les scènes, le texte de voix off français, les références et le code-scène JSON dans `shop/motionDesigns/{uid}`. Le vendeur ouvre ensuite l'onglet **Motion Design** : le moteur Canvas/MediaRecorder rend automatiquement la vidéo et l'ajoute à la boutique/au produit via Cloudinary. Le navigateur enregistre en MP4 s'il le supporte, sinon en WebM. Les fichiers TXT de voix off et de références et le JSON du motion design peuvent être téléchargés séparément. La voix off n'est pas synthétisée automatiquement en audio.


## Génération automatique d'une vidéo de présentation

Le projet `create_motion_design` est enregistré par le Worker MCP dans `msdn/v3/shop/motionDesigns/{uid}`. L'onglet Motion Design est monté en arrière-plan dans le tableau vendeur afin de détecter les nouveaux projets Claude et de lancer automatiquement le rendu, même si l'utilisateur n'a pas encore ouvert l'onglet. Le moteur crée la vidéo via Canvas + MediaRecorder sur l'appareil du vendeur, puis l'envoie sur Cloudinary et met à jour `presentationVideo` ou `videoUrl`. Le rendu se fait dans la session navigateur où l'utilisateur est connecté; il ne continue pas lorsque le navigateur/app est fermé.

Le texte de voix off et les références sont exportés à la demande en fichiers `.txt`; aucun enregistrement vocal n'est synthétisé dans ce module. Le code scène JSON reste exportable pour modification/réutilisation.
