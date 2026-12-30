# Rapport de mise à jour — Connecteur Claude MCP MS CHOP

Date : 13 décembre 2026

## Fonctionnalités ajoutées

- Gestion de permissions granulaires par clé MCP : boutique (lecture, création, modification, archivage), produits (lecture, création, modification, retrait), médias, données client pseudonymisées, analytique/conseils et demandes de retrait.
- Les permissions sélectionnées dans Centre vendeur → Connecter Claude déterminent les outils publiés par `tools/list` et les opérations autorisées par `tools/call`.
- Les droits de compte vendeur sont revalidés côté serveur à chaque appel. Les opérations sont restreintes à la boutique et aux produits appartenant à l'UID de la clé.
- Limitation de 90 requêtes par minute et par vendeur via transaction Firebase.
- Création de boutique conditionnée à un droit VIP actif ou à un paiement de création reconnu; boutique créée en brouillon.
- Gestion de fiche boutique, catalogue, informations de produits et options d'affiliation.
- Import et remplacement de photos/vidéos (avatar, logo, bannière, vidéo boutique, image et vidéo produit) vers Cloudinary depuis une URL HTTPS publique. Les secrets Cloudinary restent côté serveur.
- Lecture de clients sous forme de références pseudonymisées, courriel masqué et statistiques de commande limitées; aucune adresse, aucun numéro ni conversation privée n'est transmis au connecteur.
- Outils de consultation des ventes/vues et de recommandations basées sur les données disponibles.
- Demandes de retrait contrôlées par les moyens actifs définis dans Fondateur, vérification du solde libéré et création en état pending uniquement.
- Archivage boutique, retrait logique produit et demande de retrait nécessitent des phrases de confirmation exactes.
- Comptage de trafic par session/jour et resserrement du stockage de déduplication.

## Outils MCP exposés

`create_store`, `get_store`, `update_store`, `archive_store`, `list_products`, `create_product`, `update_product`, `deactivate_product`, `delete_product`, `upload_media_from_url`, `list_customers`, `get_shop_analytics`, `get_store_recommendations`, `request_withdrawal`.

## Fichiers importants

- `shop/MS_DIGITAL_SHOP/src/routes/api/public/shop-mcp.ts`
- `shop/MS_DIGITAL_SHOP/src/routes/api/public/shop-traffic.ts`
- `shop/MS_DIGITAL_SHOP/src/components/shop/ClaudeConnectorPanel.tsx`
- `shop/MS_DIGITAL_SHOP/src/lib/shop-state.ts`
- `shop/MS_DIGITAL_SHOP/docs/CLAUDE-MCP-AUTORISATIONS.md`
- `shop/MS_DIGITAL_SHOP/scripts/test-claude-mcp-permissions.mjs`

## Tests effectués

- Tests de permissions MCP, périmètre vendeur, confirmation d'actions sensibles, droits de création, médias, confidentialité, limite d'appels et analytics : réussis.
- Tests de partage produit, retraits configurables et affiliation : réussis.
- Test KomiPay fallback : réussi.
- Tests de réparation des flux MS Digital Network : réussis.
- Contrôle syntaxique TypeScript/TSX par transpilation : 188 fichiers `.ts`/`.tsx` parcourus, zéro diagnostic de syntaxe.

## Limites à connaître

- Le build complet n'a pas pu être lancé, car `node_modules` n'est pas disponible. `tsc --noEmit` s'arrête sur l'absence des types `vite/client` et `vitest/globals`; ce n'est pas un résultat de build réussi.
- L'import de média utilise une URL HTTPS publique et une configuration Cloudinary de Fondateur. Il ne permet pas au connecteur de téléverser directement un fichier local depuis l'interface Claude.
- Les informations client exposées sont volontairement pseudonymisées; le connecteur ne contacte pas automatiquement les clients.
- Les retraits sont des demandes en attente; aucun paiement Mobile Money n'est effectué par Claude.
- Après mise à jour, les clés MCP précédentes sans permissions granulaires doivent être remplacées par une nouvelle clé.
- Le déploiement Cloudflare et les tests réels avec Firebase, Cloudinary et les moyens de retrait restent à faire.
