# Rapport – réparations des pages publiques MSDN

Date : 22 décembre 2026

## Modifications livrées

### MS CHOP – `/shop/`
- Ajout en tête de la section vendeurs d'un bloc tarifaire : première boutique à 0 FCFA pour tout membre inscrit ; deuxième boutique à 2 000 FCFA en paiement unique.
- Mise à jour de la FAQ avec la formulation demandée.
- Clarification des retraits vendeurs : minimum 1 000 FCFA, frais de 10 %, fonds numériques libérés après 3 jours et fonds physiques après 7 jours suivant l'expédition. Une confirmation de réception peut libérer les fonds plus tôt ; une réclamation ouverte suspend la libération.
- Harmonisation de l'explication des autorisations du connecteur Claude.
- La règle est appliquée dans la fonction de tarification, la route de création de boutique et le connecteur MCP : la deuxième boutique est payante même pour un membre VIP. La règle existante à partir de la troisième boutique est conservée (gratuite pour un VIP actif, payante pour les autres).

### Accueil – `/`
- Affichage des prix publics : Pass Starter 2 300 FCFA, Pass VIP 5 750 FCFA et renouvellement Partenaire 4 000 FCFA / 30 jours après les 30 jours offerts.
- Les montants publics Starter/VIP incluent la majoration de paiement de 15 % appliquée aux montants de base configurés (2 000 et 5 000 FCFA). Le prix public est calculé par l'endpoint existant ; les tarifs configurés et promotions peuvent donc être répercutés.
- Ajout du barème Diffuseur : 1,5 FCFA par vue validée (Starter), 3 FCFA (VIP) et 4 FCFA (Partenaire), sans plafond individuel fixe pendant une campagne active. Le budget, la durée, les règles de validation et les vues acceptées restent applicables ; aucun revenu n'est garanti.
- Ajout du tableau des 54 pays avec les indicatifs, les moyens annoncés par zone, les seuils et les frais : Niger, autres pays UEMOA et autres pays africains.
- Les 54 codes pays du tableau ont été comparés au référentiel MS CHOP et à la liste de pays acceptée par le contrôleur de retrait. Un moyen de retrait précis n'est utilisable que s'il est activé par le Fondateur pour le pays concerné et visible dans le portefeuille.
- Ajout de la carte officielle MS Live avec le statut « Bientôt disponible » et la présentation des projets de lives rémunérés, formations en direct, cadeaux virtuels, invitations et abonnements en FCFA.

### À propos – `/about.html` et catalogue `/applications/`
- Harmonisation sur cinq applications et projets officiels : Espace Membres MSDN, MS CHOP, MS Agent Studio, MSDN Delivery et MS Live (bientôt disponible).
- Alignement des règles d'ouverture des boutiques et des tarifs de Pass avec l'accueil.
- Ajout de la section « Confiance & preuves » : Authenticator 2FA obligatoire pour chaque retrait de l'Espace Membres, règles de séquestre, tarifs et statut de formalisation (NIF non attribué, RCCM non immatriculé).
- Le catalogue et les textes de présentation ne décrivent pas MS Live comme déjà ouvert.

## Témoignages
Aucun témoignage vérifié de membre ou vendeur de Zinder, Niamey ou Maradi n'était fourni dans l'archive. Aucun avis fictif n'a été créé. La section explique que les avis seront publiés après réception d'un retour authentique, vérification de l'achat ou de l'usage et consentement explicite de la personne.

## Contrôles réalisés
- 31 contrôles de cohérence textuelle et structurelle réussis, dont 54 pays distincts, 3 zones, les barèmes, les cinq projets, les prix, les règles de boutique et les termes de séquestre.
- 5 vérifications d'exécution de la règle de prix boutique réussies : première gratuite, deuxième payante pour compte standard et VIP, troisième gratuite pour VIP actif, troisième payante pour non-VIP.
- Transpilation syntaxique TypeScript/TSX réussie sur six fichiers modifiés : PresentationPage, ClaudeConnectorPanel, shop-logic, shop-store, shop-mcp et le test shop-logic.
- `node --check` réussi pour les scripts JavaScript contrôlés.
- Les blocs JSON-LD des pages Accueil, À propos et Applications ont été analysés sans erreur JSON.

## Limites de vérification
- Les dépendances du projet n'étant pas installées dans cet environnement, le build Vite complet et la suite Vitest n'ont pas été exécutés.
- Aucun changement n'a été déployé sur le site de production. Le ZIP contient les sources corrigées ; un build et un déploiement restent à faire dans l'environnement Cloudflare/CI habituel.
