# Rapport de corrections — 6 décembre 2026

## Corrigé et vérifié (compilation OK, TypeScript OK, 93/93 tests réussis)
1. **« Action refusée » à l'activation/désactivation de boutique**
   - L'écran « Boutiques » (CommunityViews) écrivait directement dans Firebase : les règles le refusaient. Il passe désormais par l'API serveur `/api/public/shop-store`, qui vérifie le propriétaire.
   - L'API acceptait seulement les boutiques avec `ownerUid` : une boutique ancienne sans ce champ était refusée. La boutique est maintenant reconnue par sa clé (= UID du propriétaire) et `ownerUid` est complété. Un brouillon peut aussi être publié.
   - Les erreurs affichent le vrai message du serveur au lieu de « Action refusée ».
   - Aucune règle Firebase n'a été élargie.
2. **Produit publié invisible (ex. « Intelligence Artificielle – Guide Pratique »)**
   - Le catalogue ne reconnaissait une boutique publiée que via `ownerUid`. Il utilise maintenant aussi la clé de la boutique et le `storeId` du produit. Les produits masqués, bloqués ou de boutiques en pause restent cachés.

## Non fait dans cette passe (à traiter séparément)
- Refonte visuelle complète de toutes les pages des Workers Membre/Fondateur.
- Panier multiboutique avec paiement séparé par vendeur.
- KomiPay / MoneyFusion : aucun test possible sans identifiants sandbox → **bloqué**.
- IA multi-fournisseurs, CEO IA, Telegram, Drive : non modifiés.

## Bloqué faute d'accès
Identifiants de test KomiPay, MoneyFusion, Telegram, Google Drive, clés IA, accès Firebase réel pour tester avec des comptes.

## Déploiement
`cd shop/MS_DIGITAL_SHOP && bun install && bun run build && npx wrangler deploy`
Retour arrière : redéployer l'archive précédente `MSDN-COMPLET-FINAL-SHOP-FIX-2026-12-06.zip`.

## Ajout v3
- Audit KomiPay : la lecture de la référence est déjà tolérante (référence au niveau racine, dans `data`
  ou dans `dataTransaction`, JSON doublement encodé). Une commande n'est jamais marquée payée sur
  le seul retour navigateur. Test réel impossible sans identifiants sandbox → BLOQUÉ.
- Panier : le code groupe déjà les articles par boutique et contrôle chaque boutique côté serveur.
- Variables Cloudflare de toutes les applications listées dans VARIABLES_CLOUDFLARE.md.

## v4 — Audit KomiPay contre la doc officielle (komipay.com/index.php/docs-api)
Conforme : generateToken (login, mot de passe, api_key), generate-payment-gateway (url_retour sans https://,
lien_guichet), b2c_standard carte (crypt-cvv + keypass, numéro 4x4 avec tirets, MM/AA, infos navigateur 3DS,
redirect_portail_auth), MyNita/Amanata (code_achat, +227), check-transaction-status (apikey + reference_transaction).
Corrigé : quand KomiPay ne renvoie pas de reference_transaction (cas du Guichet, qui ne renvoie que lien_guichet),
le serveur envoyait notre propre identifiant comme référence KomiPay. Il ne le fait plus ; la commande reste
« en attente » au lieu d'être interrogée avec une fausse référence.
Limite de la doc : le Guichet ne documente ni webhook ni référence en retour. Confirmation du Guichet à
demander au support KomiPay (paramètres ajoutés à url_retour ?).
Test sandbox : cartes de test de la doc (VISA 3DS [NUMÉRO DE CARTE MASQUÉ]) avec KOMIPAY_ENV=sandbox.

## v5 — Nouveau design de l'application Membres
- Nouveau fichier `security/msdn-project/member/public/utilisateur/refonte-membre-2027.css`, chargé en dernier par `utilisateur/index.html` et `utilisateur/paiement.html`.
- Un seul style pour tous les écrans Membres : couleurs MSDN, police Manrope, cartes, boutons, champs, messages, fenêtres, menu latéral, en-tête et menu du bas.
- Aucune fonction modifiée : seul l'affichage change.
- Retour arrière : retirer la ligne `refonte-membre-2027.css` des deux pages.
- Note : un ancien test (`app.js?v=20261128-v115`) échouait déjà avant ce changement, car il attend une ancienne version du fichier.
