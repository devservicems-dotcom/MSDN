# Mise à jour ciblée MS CHOP — Achat invité et connecteur Claude

Date : 22 décembre 2026

## 1. Achat d’e-book sans inscription MSDN

- Ajout d’un parcours d’achat invité à partir du panier, uniquement lorsque les articles payés sont tous de type `ebook`.
- L’acheteur saisit une adresse e-mail de réception et utilise les moyens de paiement déjà configurés.
- Une session Firebase anonyme est utilisée techniquement pour sécuriser le paiement et rattacher la commande. Aucun mot de passe ni compte MSDN classique n’est demandé.
- Le serveur revalide le panier, les produits et les prix. Il refuse les paniers mixtes ainsi que les formations, fichiers génériques, services et articles physiques en mode invité.
- Le téléchargement invité vérifie la session, la commande payée et la présence du produit e-book exact dans cette commande. Le filigrane PDF utilise l’adresse e-mail de l’achat.
- L’écran avertit de conserver le même navigateur/appareil jusqu’au téléchargement : effacer les données du navigateur supprime la session invitée.

## 2. Configuration nécessaire avant production

1. Dans Firebase Authentication du projet utilisé par MS CHOP, activer le fournisseur **Anonymous / Anonyme**.
2. Vérifier que le compte Gmail de MS DIGITAL NETWORK est toujours relié dans Fondateur : les reçus et messages d’achat sont envoyés par le service Gmail existant.
3. Vérifier que chaque e-book à vendre possède bien un fichier numérique associé dans sa fiche.
4. Déployer la nouvelle version de MS CHOP et tester un petit achat e-book réel contrôlé, puis son téléchargement depuis le même navigateur.

Sans le fournisseur Firebase anonyme activé, l’achat sans compte est refusé avec un message explicatif. Sans Gmail connecté ou sans fichier produit attaché, l’envoi de l’e-mail ou la récupération du fichier peut échouer ; ces services doivent donc être vérifiés avant ouverture au public.

## 3. Suppression de boutique par Claude

- Ajout de l’autorisation distincte `store.delete` et de l’outil MCP `delete_store`.
- Cette permission est indépendante de `store.archive` : l’archivage reste une pause réversible ; la suppression est définitive pour la boutique et ses fiches produits.
- L’outil ne s’applique qu’à la boutique appartenant au vendeur authentifié et sélectionnée par le connecteur.
- Chaque appel exige le nom actuel exact de la boutique et la phrase `SUPPRIMER MA BOUTIQUE`.
- Les annonces publiques associées sont retirées. Les commandes déjà payées, remboursements, preuves de paiement, historiques financiers et fichiers nécessaires aux commandes passées sont conservés.
- L’action est inscrite dans le journal d’audit MCP.
- Après modification des permissions, le vendeur doit générer une nouvelle clé MCP, remplacer l’ancienne dans Claude puis reconnecter le connecteur. La génération de clé invalide l’ancienne.

## 4. Cases d’autorisation

Les cases natives de cette liste ont été remplacées par le composant Checkbox commun de MS CHOP. Les dimensions, l’alignement et l’état coché/décoché sont ainsi uniformes. Les descriptions distinguent clairement lecture, création, modification, archivage réversible, suppression définitive et demande de retrait.

## 5. Fichiers principalement concernés

- `src/components/shop/CartView.tsx`
- `src/components/shop/ClaudeConnectorPanel.tsx`
- `src/components/shop/ShopContext.tsx`
- `src/lib/firebase-admin.server.ts`
- `src/lib/guest-checkout.ts` (nouveau)
- `src/lib/shop-payment-client.ts`
- `src/lib/shop-payments.server.ts`
- `src/routes/api/public/shop-download.ts`
- `src/routes/api/public/shop-mcp.ts`
- `src/test/guest-checkout.test.ts` (nouveau)
- `docs/shop/ACHAT-INVITE-ET-CONNECTEUR-CLAUDE.md` (nouveau)
- `NOUVEAUTES.md`

## 6. Contrôles effectués

- Analyse syntaxique TypeScript/TSX/JavaScript de 399 fichiers : aucune erreur de syntaxe détectée.
- 13 contrôles de logique locaux : acceptation/refus des paniers, validation d’e-mail et accès au téléchargement e-book payé : réussis.
- 16 contrôles statiques des raccordements client/serveur, de la permission MCP, de la confirmation de suppression, de la conservation des historiques et de la documentation : réussis.
- Archive ZIP finale testée avec `unzip -t`.

## 7. Limites

Le dossier de travail ne contient pas `node_modules` et Bun n’est pas installé. La suite Vitest complète, le lint et la compilation Vite n’ont donc pas été exécutés ici. Aucun déploiement Cloudflare/Firebase ni paiement réel n’a été lancé depuis cette session. Les étapes de configuration Firebase/Gmail et le test de production ci-dessus restent obligatoires.
