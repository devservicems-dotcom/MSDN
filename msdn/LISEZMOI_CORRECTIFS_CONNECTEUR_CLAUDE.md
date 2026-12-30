# Correctifs connecteur Claude (MS CHOP) — v3

Copier ces 5 fichiers par-dessus ceux du projet (mêmes chemins), déployer sur Cloudflare, puis générer UNE nouvelle clé
(Centre vendeur > Connecter Claude > « Tout autoriser ») et la remettre dans l'en-tête `x-api-key` du connecteur.

## Comment Claude travaille maintenant
1. DISCUSSION D'ABORD : Claude lit la boutique (`get_store_recommendations`, `get_market_insights` : catalogue, offre de la marketplace par
   type/catégorie, prix médians, catégories peu concurrencées, trafic), propose 2-3 idées pour attirer des clients et pose ses questions.
   Le connecteur envoie ces consignes à Claude dès la connexion.
2. APERÇU : `preview_ebook` montre plan, pages, prix comparé au marché et alertes, sans rien créer.
3. CRÉATION seulement après ton accord : `publish_ebook` (phrase `PUBLIER CET E-BOOK` obligatoire). Le serveur fabrique le PDF,
   l'envoie en fichier privé, génère la couverture et crée la fiche, sans lien ni fichier à fournir.

Aussi : suppression définitive `purge_product` (SUPPRIMER DEFINITIVEMENT),
liens Google Drive/Dropbox acceptés, délai d'import borné, bugs `isError` et id JSON-RPC corrigés.

À vérifier après déploiement (non testable hors ligne) : envoi vers Cloudinary; la couverture est un SVG converti en PNG par Cloudinary
(s'il le refuse, le produit est publié avec son PDF et le message l'indique). Les données de marché mesurent l'offre, pas la demande réelle.

## Correctif v4 (14 décembre 2026)
Fichiers modifiés : `shop/MS_DIGITAL_SHOP/src/routes/api/public/shop-mcp.ts`, `src/components/shop/ClaudeConnectorPanel.tsx`,
`scripts/test-claude-mcp-permissions.mjs`, `docs/CLAUDE-MCP-AUTORISATIONS.md`.

1. **Image envoyée directement par Claude, sans lien** : nouvel outil `upload_media` (avatar, logo, bannière, image produit) et champs
   `imageSvg` ou `imageBase64` + `imageMime` dans `create_product` / `update_product`. Le serveur envoie l'image à Cloudinary et l'applique.
   Permission requise : `media.upload`. Les liens (`upload_media_from_url`) restent possibles, surtout pour les vidéos.
2. **Livre** : `publish_ebook` n'exige plus que `products.create` (avant, il demandait aussi `media.upload` et échouait avec une clé « produits » seule).
3. **Plusieurs autorisations** : le panneau « Connecter Claude » propose 4 ensembles (Lecture seule, Produits et e-books, Vendeur complet,
   Tout autoriser) et les cases restent toutes visibles. Sélection par défaut : « Produits et e-books ».
4. **Bug de modification** : avec Zod 4, `update_product` remettait description vide, type « service », catégorie « Général », image vide et
   destinations par défaut à chaque modification (même pour un simple prix ou une photo). Un schéma de modification sans valeurs par défaut le corrige.
5. Messages d'erreur plus précis (champ fautif indiqué) et limite de requête portée à 1 Mo pour les images.

Après déploiement : Centre vendeur > Connecter Claude > choisir un ensemble > générer une NOUVELLE clé > la remettre dans `x-api-key` du connecteur,
puis reconnecter le connecteur (ou ouvrir une nouvelle conversation). Sans nouvelle clé, Claude ne voit pas les nouveaux outils.
