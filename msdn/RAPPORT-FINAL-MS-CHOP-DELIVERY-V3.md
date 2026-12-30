# MS CHOP + MSDN DELIVERY — rapport de finalisation

Date : 12 décembre 2026  
Base de travail : archive `MSDN-DELIVERY-V2-COMPLETE-2026-12-12.zip`

## 1. Ce qui a été conservé

- La boutique MS CHOP existante, son catalogue, les comptes Firebase, les commandes et l'espace vendeur.
- Les parcours de paiement KomiPay et MoneyFusion : leurs intégrations n'ont pas été remplacées.
- Les protections et règles Firebase déjà présentes : aucun élargissement des règles de la base de données.
- Les outils d'administration et de support existants.

## 2. Nouvel espace livreur indépendant

- Nouvelle page publique : `/shop/livreur` (URL complète après déploiement : `https://msdigitalnetwork.site/shop/livreur`).
- Le portail livreur est séparé de l'espace membre MSDN. Une personne peut demander à devenir livreur sans abonnement membre.
- Connexion par compte Firebase avec adresse e-mail vérifiée.
- Formulaire de candidature : nom, téléphone, pays, ville et quartiers desservis.
- Un profil reste hors ligne et ne reçoit aucune commande avant approbation par le Fondateur.
- Le livreur approuvé peut passer en ligne ou hors ligne et traiter ses propositions depuis ce portail.

## 3. Affectation automatique des livreurs

- Le paiement d'une commande physique transmet désormais le pays, la ville, le quartier et l'adresse détaillée jusqu'aux commandes vendeur et acheteur.
- Le vendeur ne choisit plus le livreur et ne peut plus affecter manuellement un compte.
- Le serveur sélectionne uniquement un livreur approuvé et en ligne, dans le même pays et la même ville, dont les zones déclarées couvrent le quartier demandé (ou qui a déclaré couvrir toute la ville).
- Entre les candidats éligibles, la charge de missions actives et la date de dernière affectation servent à équilibrer les propositions. Un livreur ayant refusé une mission est écarté de cette commande pendant 24 heures.
- Un livreur ne reçoit pas plus de trois missions actives par la sélection automatique.
- Si aucun partenaire ne correspond à la zone ou n'est disponible, la commande reste en recherche. Le Worker la réexamine avec son Cron de maintenance toutes les cinq minutes.
- Les changements de livreur/transferts sont eux aussi attribués automatiquement. Lorsqu'un colis a déjà été récupéré, la remise physique entre livreurs doit être confirmée.

## 4. Sécurité des commandes et des livraisons

- Pour une commande physique, les étapes d'expédition ne peuvent plus être déclarées arbitrairement par le vendeur dans les outils vendeur de la boutique.
- L'acheteur peut générer un code de réception à six chiffres ; le code expire après 30 minutes et les tentatives sont limitées côté serveur.
- Le livreur ne peut confirmer la remise avec le code qu'après acceptation et prise en charge de la mission.
- Une photo de remise peut être ajoutée comme preuve complémentaire ; elle ne remplace pas le code de réception.
- Les données privées de destination (nom, téléphone et adresse) sont transmises uniquement au livreur affecté après son acceptation.
- Le suivi GPS est désactivé par défaut et demande un consentement explicite pour chaque mission. Il peut être arrêté et les positions sont masquées lorsque la mission est terminée.
- Les réclamations acheteur/vendeur/livreur et les preuves restent accessibles à l'examen du Fondateur. Les litiges clôturés ne peuvent pas être modifiés par les participants.

## 5. Modération des vendeurs et produits

- Les signalements existants de produits et de boutiques sont conservés et les motifs couvrent désormais explicitement les faux vendeurs, les fraudes, les produits non conformes, interdits ou dangereux, ainsi que les contenus inappropriés.
- Le panneau d'administration existant permet toujours d'examiner les signalements, de masquer un produit et de désactiver une boutique.
- Les décisions sensibles de livraison (approbation/suspension des livreurs, examen des preuves et résolution de litiges) restent réservées aux fonctions Fondateur côté serveur.
- Un signalement n'entraîne pas une sanction automatique : les éléments doivent être examinés afin d'éviter de pénaliser abusivement un vendeur, un livreur ou un acheteur.

## 6. Interface

- Boutique rebaptisée et harmonisée sous le nom MS CHOP.
- Accès direct à l'espace livreur depuis la navigation mobile et ordinateur.
- Portail livreur dédié avec tableaux de bord, propositions, missions actives, historique, preuve photo et suivi volontaire.
- Le vendeur voit l'état de l'affectation automatique au lieu d'une liste de livreurs à choisir.
- Les acheteurs voient un message d'attente pendant la recherche automatique et un accès au code sécurisé lorsque le colis est en cours de livraison.

## 7. Vérifications effectuées

- `node --check` : scripts JavaScript serveur et interfaces modifiées vérifiés.
- `scripts/test-delivery-logic.mjs` : réussi, y compris la sélection par zone, les zones multiples, la limite de charge, l'exclusion après refus et le cas sans couverture.
- `scripts/test-delivery-server-security.mjs` : réussi, y compris l'interdiction de sélection manuelle, le transfert automatique, les contrôles d'accès, les preuves, le GPS et les règles de données.
- Analyse syntaxique TypeScript/TSX : 15 fichiers vérifiés, aucune erreur de syntaxe.
- Suite globale des tests du Worker Membres : 112 tests réussis sur 124 ; 12 anciens tests d'autres modules échouent encore (thème, SEO, TOTP, interface membre, etc.). Ces échecs ne concernent pas les deux tests ciblés MSDN DELIVERY, qui passent tous les deux. Un exemple de décalage déjà présent dans le projet : `test-task-tutorial.mjs` attend `styles.css?v=20261212-delivery-v1`, alors que la page contient déjà `styles.css?v=20261212-delivery-v2`.

## 8. Limites de validation et mise en production

- Le build complet de la boutique n'a pas pu être exécuté dans cet environnement : les dépendances du projet ne sont pas installées dans l'archive et la commande `vite build` échoue avec `vite: not found`. L'analyse syntaxique ne remplace pas un build TypeScript/Vite complet.
- Les paiements réels KomiPay/MoneyFusion et les notifications Firebase n'ont pas pu être testés en production depuis cet environnement.
- Les modifications sont intégrées au code source du ZIP, mais elles ne sont pas déployées sur le domaine en ligne.
- Pour activer le nouveau parcours, déployer la boutique depuis `shop/MS_DIGITAL_SHOP`, puis redéployer le Worker Membres qui gère `/fn/delivery`. Déployer aussi les fichiers Fondateur modifiés. Conserver les variables et liaisons déjà utilisées par le projet, notamment Firebase Admin, la base Firebase et le bucket R2 privé des preuves, ainsi que le Cron existant toutes les cinq minutes.
- Après déploiement, approuver les premiers profils livreurs dans le panneau Fondateur. Les livreurs doivent déclarer précisément les quartiers réellement desservis. Les commandes sans livreur correspondant resteront en recherche plutôt que d'être confiées à une personne hors zone.
