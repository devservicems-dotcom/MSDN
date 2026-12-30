# Rapport de corrections MSDN — 9 décembre 2026

## Corrections livrées

### Membres MSDN
- Refonte compacte de **Mon réseau** : UID raccourcis à l’écran, blocs de groupes/filleuls/commissions repliables et présentation plus courte.
- Le paiement d’un abonnement pour un filleul est bloqué côté interface lorsque le solde disponible est insuffisant. Le solde estimé ne peut plus devenir négatif ; l’utilisateur est invité à recharger son portefeuille.
- Formulaire de publication d’e-book, édition du profil VCF, répertoire professionnel, consignes de campagne et historiques Diffuseur rendus repliables pour réduire la longueur des pages.
- Les e-books provenant de MS Digital Shop renvoient vers la fiche produit Shop ; aucune adresse de PDF privé n’est ajoutée au catalogue public MSDN.
- Le suivi des paiements affiche les références disponibles. Le portail bancaire OTP/3-D Secure s’ouvre à la demande de l’utilisateur, sans redirection automatique. Si le prestataire ne retourne pas de lien OTP ou de référence, l’interface le signale au lieu d’en fabriquer.

### Centre Fondateur
- Ajout du logo officiel MSDN dans l’en-tête, avec dimensions adaptées aux écrans mobiles et de bureau.

### MS Digital Shop
- Centrage géométrique du logo et du nom dans l’en-tête, indépendamment des boutons latéraux.
- Retrait des cartes de boutiques de l’accueil du catalogue ; elles restent accessibles dans l’onglet **Boutiques**. Les cartes et logos de boutique sont centrés.
- Les nouveaux e-books sont dirigés vers la bibliothèque E-books MSDN et exclus de Marketplace. Le serveur retire également les anciennes entrées Marketplace d’un e-book.
- Synchronisation des métadonnées de la fiche e-book vers MSDN. Le PDF payant reste privé dans Shop et passe par le parcours de commande/livraison contrôlé.
- Amélioration du parcours 3-D Secure : références MSDN et prestataire visibles lorsqu’elles sont renvoyées ; lien OTP présenté comme action explicite. Aucun lien OTP ni statut de paiement n’est inventé.
- Notifications en application pour les événements de boutique/produit, les promotions des produits suivis, et les ventes/paiements après confirmation réelle du prestataire. Les notifications d’achat existantes acheteur/vendeur sont conservées.

## Vérifications effectuées

- Syntaxe JavaScript de tous les fichiers JS/MJS/CJS des modules Membres et Fondateur : OK.
- Analyse syntaxique TypeScript/TSX des 175 fichiers Shop : 0 erreur.
- Tests de régression exécutés avec succès :
  - réparations MSDN V77 et interface Fondateur ;
  - ergonomie des références KomiPay et absence de redirection OTP automatique ;
  - pages Mon réseau, Diffuseur, VCF et notifications ;
  - publication et routage des e-books ;
  - séparation Boutique/Accueil, notifications et métadonnées Shop.

## Limites à connaître avant déploiement

- **La compilation complète Vite et l’ensemble de la suite Vitest n’ont pas été exécutés** : le ZIP source ne contient pas `node_modules` et aucun cache de dépendances local n’était disponible. Le contrôle TypeScript effectué est un contrôle de syntaxe, pas un typage complet ni une compilation.
- **Aucun paiement réel n’a été lancé**. Les parcours KomiPay et MoneyFusion dépendent des clés et réponses du compte marchand en production. Une référence ou un lien OTP ne peut apparaître que si le prestataire le retourne ; il faut faire un test marchand contrôlé après configuration.
- **Les alertes dans l’application** sont enregistrées dans la base. Les notifications push sur le téléphone nécessitent les variables Worker `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` et `VAPID_SUBJECT`, ainsi que l’autorisation de notification du membre.
- Aucun déploiement Cloudflare n’a été effectué et aucun secret de production n’a été ajouté à cette archive.

## Suite recommandée

Installer les dépendances de chaque application avec son gestionnaire de paquets, lancer les builds et tests complets, configurer les variables secrètes déjà prévues, puis effectuer un test de paiement réel à faible montant et un test push sur un appareil avant publication.


## Complément Shop — cercle du logo dans chaque boutique
- La page détaillée d’une boutique (celle du vendeur connecté ou celle d’un autre vendeur) affiche maintenant le logo dans un cercle fixe, parfaitement rond et centré.
- Le cercle possède un anneau bleu/cyan, un fond propre, un recadrage centré et une taille responsive.
- Si aucune image de logo n’est définie, l’initiale du nom apparaît au centre du même cercle.
- Contrôle de régression ajouté pour vérifier le composant du cercle et son libellé accessible.
