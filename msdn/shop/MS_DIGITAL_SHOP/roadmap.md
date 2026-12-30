# Feuille de route — plan du 20 décembre 2026 (docs/PLAN-2026-12-20.md)

## Fait
- Tout le code remis dans ce projet : MS CHOP (racine), Membres, Fondateur, Founder MCP, Gestionnaire IA, Livraison, Growth (`workers/`), MS AGENT STUDIO (`agent-studio/`).
- MS CHOP 1.1 : onglets Mode IA · Produits · Boutiques · Afrique ; menu bas Accueil · Catégories · Messages · Panier · Compte ; bouton IA flottant ; recherche avec micro ; bannières ; « Réduction immédiate » ; catégories en icônes ; note des produits.
- MS CHOP 1.2 : 54 pays d'Afrique (page Afrique par pays, choix du pays à la livraison).
- MS CHOP 1.4 : onglet « Motion Design » et noms de prestataires retirés des pages.
- MS CHOP 1.5 : carte bancaire supprimée (écran et serveur) ; Mobile Money avec logos ; MyNITA / AmanaTa réservés aux numéros +227.

- MS CHOP (suite) : recherche par photo, « Meilleures ventes » et nombre de ventes sur les produits, chiffres de la boutique (produits, ventes, ancienneté), Mon compte avec Adresses / Coupons / Historique, adresses proposées dans le panier.
- Fondateur : durée des statuts réglable (statuts et Statut Pro séparés, 1 h à 30 jours, médias effacés) ; gestion MS CHOP en vraies pages (plus de cadre intégré) ; 5 nouveaux types de travaux et paiement au pourcentage ; illustration manquante du menu corrigée ; tests remis en marche (49 passent).
- Membres : les statuts suivent la durée choisie par le Fondateur ; tests remis en marche (129 passent).
- MS AGENT STUDIO : slogan « Imaginez. Créez. Automatisez. Réalisez. » et mention « un projet de MS DIGITAL NETWORK ».

## Reste à faire — MS CHOP
- [ ] Fiche boutique : livraison à temps et temps de réponse (aucune donnée enregistrée aujourd'hui).
- [ ] Parcours connecté à tester (paiement, compte, espace vendeur, administration) — attend un compte de test et les secrets Firebase / paiements.
- [ ] Agent IA WhatsApp de la boutique (serveur Termux, QR / code à 8 chiffres).
- [ ] Connecteur Claude : test réel — attend les secrets.
- [ ] SEO : une page par niche et par pays, sitemap détaillé.
- [ ] APK Android Boutique + Livreur.

## Reste à faire — autres applications
- [ ] 2. MS AGENT STUDIO V2 : nouveau design, studio de création, runner, documentation, ZIP final.
- [ ] 3. Membres : carte bancaire à retirer (une quinzaine d'écrans de paiement et leurs tests), noms de prestataires à retirer, style unique à la place des 70 fichiers, pages courtes, cause du VPN.
- [ ] 4. Fondateur : style unique, menu par familles, paiement automatique des travaux sur le portefeuille, un test par page.
- [ ] 5. Livraison (nouvelle interface, suivi en direct, zones Afrique).
- [ ] 6. Growth, 7. Gestionnaire IA, 8. Founder MCP.
- [ ] Tests anciens à revoir : 6 côté Membres, 2 côté Fondateur (ils échouaient déjà avant ces changements).
- [ ] Contrôle final de bout en bout et rapport.

## Reste à faire — adresses (27 décembre 2026)
- [ ] MS BUILD : activer `projet.msdigitalnetwork.site` (DNS générique, route, variable `SITES_HOST_SUFFIX`) — attend la permission « DNS : Edit » sur le jeton Cloudflare.
- [ ] MS Agent Studio : `studio.msdigitalnetwork.site` est branché ; il reste à en faire l'adresse officielle dans l'application (liens, aperçus de partage, `APP_ORIGIN`) puis à la redéployer.
- [ ] Pages Contact, Tarifs, Remboursement : les mentions « À COMPLÉTER » ont été retirées des pages (le propriétaire ne connaît pas encore ces informations). À rajouter quand elles seront connues : numéro WhatsApp, adresse postale, durée des Pass Starter et VIP, conditions d’annulation d’un Pass, délai et mode de remboursement.
