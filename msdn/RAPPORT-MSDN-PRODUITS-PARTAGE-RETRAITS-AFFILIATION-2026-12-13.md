# MSDN Marketplace — partage produit, retraits dynamiques et affiliation

Date : 13 décembre 2026

## Modifications intégrées

### Pages publiques de produit
- Chaque fiche produit publique possède les actions « Copier le lien » et « Partager ».
- Le lien canonique ouvre directement `https://msdigitalnetwork.site/shop/?produit=<id>`.
- La fiche affiche les informations disponibles du produit et l'action « Acheter maintenant » ajoute le produit au panier puis ouvre le parcours de commande/paiement déjà présent.
- Dans l'espace vendeur, chaque produit publié dans MS CHOP dispose maintenant d'actions distinctes pour copier et partager sa page achetable.
- Les produits masqués ou qui ne sont pas publiés dans MS CHOP ne proposent pas de lien public achetable.

### Retraits vendeurs et affiliés
- Les deux écrans lisent la liste depuis `msdn/v3/publicConfig/withdrawMethods`, la configuration gérée dans Fondateur → Moyens de retrait.
- Seuls les moyens actifs sont affichés. La liste du vendeur et celle de l'affilié se mettent à jour en temps réel.
- L'utilisateur choisit un moyen visible, puis indique son numéro ou identifiant de réception.
- Le serveur revalide l'identifiant et l'état actif du moyen avant d'enregistrer la demande. Le nom du moyen et le destinataire sont conservés dans la demande et visibles pour le traitement administratif.
- Si Fondateur désactive ou supprime un moyen alors qu'un écran est ouvert, l'API refuse la demande avec un message invitant à actualiser la liste.
- Les retraits restent des demandes à traiter par l'équipe ; ce changement ne déclenche pas un virement automatique.

### Affiliation
- L'espace affilié liste les produits publiés dont le vendeur a activé l'affiliation et défini un taux valide.
- Chaque fiche affiliée propose son propre lien direct au produit, avec le code de l'affilié (`ref`).
- L'ouverture du lien enregistre le code et l'heure localement pour une attribution de 30 jours.
- Au paiement, le serveur vérifie le code, l'identité du membre, l'auto-parrainage, l'état du compte et l'ancienneté de l'attribution. Un code expiré ou invalide ne bloque pas l'achat ; il ne génère simplement pas de commission.
- La commission n'est créée que pour les produits qui acceptent l'affiliation. Elle reste en attente jusqu'à la libération de la commande par le mécanisme de séquestre existant.
- L'espace affilié affiche les commissions et permet de demander un retrait à partir du minimum existant de 2 000 FCFA.

## Tests exécutés

- `node scripts/test-product-sharing-withdrawals-affiliate.mjs` : OK.
- `node scripts/test-msdn-repair-flows.mjs` : OK.
- `node scripts/test-komipay-status-fallback.mjs` : OK.
- Transpilation syntaxique TypeScript/TSX de 14 fichiers modifiés : OK.
- Validation JSON de `package.json` et des règles Firebase : OK.

Le script spécifique est disponible via `npm run test:marketplace-sharing`.

## Déploiement et limites

- Déployer la nouvelle version de MS DIGITAL SHOP sur le Worker / environnement Cloudflare utilisé par le domaine `msdigitalnetwork.site`.
- Vérifier dans Fondateur → Moyens de retrait qu'au moins un moyen est actif, avec son nom et son logo éventuel.
- Faire un essai avec deux comptes distincts : un vendeur qui active l'affiliation sur un produit, un affilié qui partage son lien, puis un acheteur qui ouvre le lien et passe une commande de test.
- Tester les demandes de retrait vendeur et affilié avec un moyen actif, puis désactiver ce moyen pour confirmer que l'API bloque une ancienne sélection.
- Le dossier ne contient pas les identifiants secrets de production et `node_modules` n'était pas présent dans l'environnement de travail. Le build complet, les transactions réelles, les retraits réels et le déploiement de production n'ont donc pas été exécutés ni certifiés ici.
