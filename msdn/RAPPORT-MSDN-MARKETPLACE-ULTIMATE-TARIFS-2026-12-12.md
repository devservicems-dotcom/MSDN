# MS CHOP / MSDN DELIVERY — évolution tarifaire et revenus partenaires

**Date : 12 décembre 2026**  
**Base :** archive MS CHOP PREMIUM déjà fournie. Le projet existant a été modifié ; il n’a pas été reconstruit depuis zéro.

## Fonctions livrées dans cette évolution

### Grille tarifaire indépendante pour les livreurs

- Un livreur doit disposer d’un profil MSDN approuvé pour publier ses prix.
- Il peut ajouter jusqu’à 40 lignes tarifaires, avec une ville, un quartier/une zone et un prix en FCFA.
- Il peut publier un tarif pour « Tous les quartiers » d’une ville, ou des prix distincts pour plusieurs quartiers et plusieurs villes.
- Le serveur valide les champs, les doublons et les montants (100 à 500 000 FCFA). Un tarif invalide n’est jamais utilisé pour le devis.
- Le livreur peut modifier ou supprimer ses lignes tarifaires. La grille reste rattachée à son compte MSDN existant.

### Devis et affectation automatique

- À la commande, l’acheteur saisit le pays, la ville et le quartier, puis demande le calcul du tarif.
- MSDN compare les livreurs approuvés, connectés, disponibles et desservant cette destination.
- Le tarif le plus bas parmi les profils admissibles est présenté à l’acheteur avant paiement. L’acheteur ne choisit pas un livreur et le vendeur ne peut pas forcer une affectation manuelle.
- Le devis est lié à l’acheteur et à sa destination, expire après 20 minutes avant paiement, et son montant est conservé pendant l’affectation.
- Si une mission doit être transférée, le serveur cherche automatiquement un remplaçant dont le tarif publié correspond au prix déjà accepté. Le prix convenu ne change pas silencieusement.

### Règlement du livreur

Le tarif du livreur est séparé du prix des articles et des frais de boutique. Il apparaît avant la commande, dans le récapitulatif et dans le reçu. **Dans cette version, l’acheteur règle ce tarif directement au livreur à la réception.** Il n’est pas ajouté une deuxième fois au paiement en ligne de la boutique et ne transite pas par le portefeuille MSDN. MSDN ne peut donc pas certifier à distance qu’un règlement en espèces a réellement été remis : les deux parties doivent vérifier le montant convenu au moment de la livraison.

### Espace partenaire livreur

- Interface responsive de gestion des tarifs par ville et quartier.
- Ajout, suppression, enregistrement et annulation des modifications non enregistrées.
- Affichage du tarif convenu sur chaque mission et d’un total indicatif associé aux livraisons confirmées.
- Le total indicatif n’est pas présenté comme une somme encaissée par MSDN : le paiement reste direct entre les parties.
- L’identité et le numéro de téléphone restent liés au profil MSDN ; les coordonnées privées sont affichées dans le cadre de la mission acceptée, pas dans le catalogue public.

## Outils vendeur déjà présents et conservés

Le projet source conserve le Centre vendeur existant : gestion des produits, commandes, boutique, statistiques de ventes, liste de clients, promotions/coupons et connexion Claude. Il conserve aussi les parcours existants d’achat de produits physiques et numériques, l’authentification Firebase, les paiements KomiPay/MoneyFusion, les reçus et le suivi des commandes.

Ces fonctions existantes permettent notamment de vendre des produits, de suivre les commandes et les revenus de ventes, et de lancer des promotions. La livraison ajoute une possibilité de revenu distincte pour les livreurs partenaires. Aucun gain n’est garanti : les revenus dépendent des ventes réelles, des livraisons effectuées et des prix acceptés.

## Vérifications exécutées

Réussis dans cette session :

- `test-delivery-logic.mjs` — règles de livraison, tarifs exacts, tarif ville entière, sélection du tarif admissible le moins cher et conservation du tarif convenu.
- `test-delivery-server-security.mjs` — authentification, sécurité des missions, endpoints tarifaires, transferts automatiques et règles serveur.
- `test-shop-courier-checkout-handover.mjs` — choix livraison/retrait, profil livreur et codes de remise.
- `test-shop-courier-tariff-checkout.mjs` — raccordement de la grille tarifaire, devis acheteur, reçu et séparation des frais.
- Vérification syntaxique TypeScript/TSX des fichiers modifiés avec le transpileur TypeScript.
- `test-komipay-status-fallback.mjs` — réussi.

## Limites à connaître avant production

- Les dépendances frontend ne sont pas installées dans l’environnement de modification. Le build Vite complet et le contrôle de types TypeScript complet n’ont donc pas pu être exécutés ici.
- Deux scripts généraux de l’archive (`test-msdn-repair-flows.mjs` et `test-seo-shell.mjs`) échouent aussi sur la copie de référence précédente, pour des assertions liées au parcours OTP et à un chemin `src/routes/index.tsx` absent ; ils ne sont pas causés par les changements tarifaires.
- Le comportement Firebase réel, les paiements et les notifications de production nécessitent les services et variables configurés dans le compte du propriétaire. Cette archive n’a pas été déployée sur le domaine.
- Aucun système de portefeuille, d’escrow ou de paiement automatique des livreurs n’a été inventé. Le tarif livreur est réglé directement à réception comme décrit ci-dessus.

## Déploiement

Déployer séparément l’application Shop et le Worker Membres à partir de leurs répertoires/configurations existants. Ne pas élargir les règles Firebase pour exposer les tarifs ou les coordonnées privées : les mises à jour passent par l’API authentifiée du Worker.
