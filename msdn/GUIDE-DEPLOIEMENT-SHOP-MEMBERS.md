# Guide court de déploiement — MS CHOP et MS Members

1. Déployer le Worker / l'application MS CHOP depuis `shop/MS_DIGITAL_SHOP` avec les dépendances installées conformément au README du projet.
2. Déployer le Worker Members qui contient les fichiers `server/product-publish.js`, `server/content-remove.js`, `server/content-delete.js`, `server/payment-initiate.js` et `public/utilisateur/app.js`.
3. Dans Firebase Console → Realtime Database → Rules, publier le fichier `security/msdn-project/member/database.rules.json` après vérification du projet Firebase sélectionné.
4. Dans Firebase Console → Authentication → Sign-in method, activer **Anonymous** pour les achats d'e-books sans compte membre permanent.
5. Vérifier que l'envoi d'e-mails MS CHOP est configuré et fonctionnel. Les e-mails de livraison et de reçu sont le moyen de récupération pour un acheteur invité.
6. Tester avec des fiches et des adresses e-mail de test avant toute mise en production.

## Tests fonctionnels recommandés
- Publier un produit depuis MS Members, le retrouver sur MS CHOP, puis l'acheter uniquement depuis MS CHOP.
- Partager le produit depuis MS Members et confirmer que l'URL contient `/shop/?produit=`.
- Supprimer le produit et vérifier son retrait de MS Members et de MS CHOP.
- Vérifier qu'un ancien acheteur conserve l'accès à un produit numérique déjà payé.
- Créer un vrai produit de type e-book dans MS CHOP avec un fichier protégé et un prix de 0 FCFA ; finaliser la commande comme visiteur avec un e-mail valide.
- Vérifier qu'un service, une formation, un fichier non eBook ou un produit physique ne peut pas être acheté sans compte membre.
- Modifier le nom, le téléphone, le pays, la profession, la présentation et la photo d'un compte de test ; vérifier que soldes et abonnements sont inchangés.
