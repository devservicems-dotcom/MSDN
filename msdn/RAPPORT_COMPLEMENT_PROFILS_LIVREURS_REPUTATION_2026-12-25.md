# Complément MSDN — profils livreurs, avis et réputation des boutiques

Date : 25 décembre 2026

## 1. Profils publics des livreurs

- Nouvelle route publique `/livreurs/{uid}` et API `GET /fn/delivery/public-courier?uid=...`.
- Seuls les livreurs approuvés et dont l'identité est validée sont publiés.
- La fiche affiche le nom, la ville/pays, le badge d'identité vérifiée, la moyenne d'avis, le nombre d'avis, les livraisons terminées et le taux de réussite.
- Le numéro de téléphone, l'e-mail, les pièces KYC, les adresses et les coordonnées GPS ne sont jamais affichés sur cette fiche.
- Les avis publics sont limités aux 40 plus récents et sont nettoyés côté serveur.

## 2. Avis vérifiés après livraison

- L'acheteur et le vendeur d'une mission peuvent noter le livreur après que la mission est passée à `delivered`.
- Note obligatoire de 1 à 5, commentaire facultatif (800 caractères maximum).
- Une seule note par participant et par mission ; transaction Firebase pour éviter les doublons concurrents.
- Les avis sont associés à une mission terminée et marqués `verifiedDelivery`.
- La moyenne et le nombre d'avis sont recalculés côté serveur. Le lien vers le profil public est ajouté à la mission terminée.

## 3. Vérification de l’adresse e-mail par Gmail (mise à jour du 25/12/2026)

- Ajout des actions `send_phone_code` et `confirm_phone_code`.
- Intégration Termii côté serveur : le code à six chiffres est envoyé par le fournisseur et seul son hash est conservé dans Firebase.
- Expiration après 10 minutes, limitation à un envoi par minute et maximum cinq essais de validation.
- Le dépôt d'une candidature livreur est refusé tant que le numéro exact n'a pas été vérifié.
- Configuration Cloudflare requise : `TERMII_API_KEY`, `TERMII_SENDER_ID`, et facultativement `DELIVERY_OTP_CHANNEL` (`generic` pour SMS, `whatsapp` si le compte Termii est habilité à ce canal).
- Aucun code OTP ni secret fournisseur n'est intégré au dépôt. L'envoi réel ne peut être validé sans les identifiants du propriétaire.

## 4. Réputation publique des boutiques MS CHOP

- Extension GET de `/api/public/shop-store?storeId=...`.
- Agrégation côté serveur des avis produits vérifiés de la boutique, des commandes confirmées `delivered`, et des durées mesurables entre expédition (`shipping.shippedAt`) et confirmation de réception (`buyerConfirmedAt`).
- La fiche boutique affiche la note moyenne et le nombre d'avis, les ventes confirmées et le délai moyen expédition → confirmation de réception avec le nombre de mesures.
- Les données de commandes restent côté serveur ; aucun détail personnel de commande n'est renvoyé à la page publique.
- La note affichée est un agrégat des avis de produits de la boutique, pas un avis vendeur distinct.

## 5. Fichiers modifiés

- `security/msdn-project/member/server/delivery.js`
- `security/msdn-project/member/src/worker.js`
- `security/msdn-project/member/public/utilisateur/delivery-ui.js`
- `security/msdn-project/member/scripts/test-public-courier-profile-reviews-phone.mjs`
- `shop/MS_DIGITAL_SHOP/src/routes/api/public/shop-store.ts`
- `shop/MS_DIGITAL_SHOP/src/components/shop/CommunityViews.tsx`

## 6. Vérifications exécutées

- `node --check` sur les trois fichiers JavaScript modifiés.
- Tests ciblés existants : KYC privé, sécurité Delivery, zones/profil livreur, logique de livraison.
- Nouveau test statique : route de profil public, validation KYC, avis après livraison, intégration Termii et réputation boutique.
- Transpilation syntaxique TypeScript/TSX sans erreurs de syntaxe sur les deux fichiers MS CHOP modifiés.
- La compilation complète et les tests de production MS CHOP n'ont pas été exécutés, car les dépendances ne sont pas installées dans cet environnement.

## 7. Étapes avant production

1. Vérifier que Gmail OAuth est toujours connecté sur le Worker Membres et que `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` et `GMAIL_TOKEN_ENCRYPTION_KEY` sont présents.
2. Vérifier le statut de la boutique et les données de commandes sur une boutique réelle ; l'agrégat compte les commandes `delivered` uniquement.
3. Installer les dépendances selon le lockfile existant, lancer le build et les tests complets MS CHOP.
4. Déployer les Workers et l'application MS CHOP ; tester une candidature livreur de bout en bout, un avis après livraison et une fiche boutique publique.

**Statut :** fonctionnalités codées dans les sources et tests ciblés passés. Envoi OTP réel, compilation complète et déploiement distant non confirmés.
