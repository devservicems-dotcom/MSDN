# MSDN — Passe 8 (9 décembre 2026)

Base : `MSDN-V2-PASSE7-2026-12-09.zip`. Rien n'a été mis en ligne. Aucune donnée réelle n'a été modifiée.
Les écrans internes ont été ouverts avec le compte Fondateur, en lecture seulement (aucun paiement, aucune publication, aucun envoi).

## 1. Ce qui a été trouvé

- **Growth Engine « ne se connecte pas »** : la page en ligne fonctionne et ses réglages serveur sont complets, mais elle demandait un
  **second mot de passe** (différent de celui du compte Fondateur) et ne retenait pas la session après un rechargement.
- **Boutique trop chargée** : sur ordinateur, la photo du bandeau sortait de son cadre et poussait le titre vers le bas ; sur téléphone,
  l'en-tête contenait cinq boutons dont deux en double avec la barre du bas ; deux boutons « Se connecter » à l'écran.
- **Page « Comment ça marche »** : les blocs restaient invisibles tant qu'on ne faisait pas défiler la page.
- **Page Boutiques** : « Aucune boutique publiée » s'affichait pendant le chargement.
- **Espace Membres** : chaque page répétait son titre deux fois (titre de page, puis même titre dans le premier bloc), avec un logo en
  double à côté ; icônes de menu disparates. La rubrique « Assistant IA » est réservée aux Partenaires : les autres membres n'avaient
  pas d'aide qui répond tout de suite.
- **Espace Fondateur** : deux boutons flottants recouvraient le bas de chaque écran ; tableaux illisibles sur téléphone.

## 2. Ce qui a été fait et vérifié

### Boutique MS CHOP
- Bandeau d'accueil sobre : titre, recherche, deux repères de confiance. Photo cadrée à droite sur ordinateur.
- En-tête téléphone : logo, menu, connexion. Le panier reste dans la barre du bas, le mode sombre dans le menu.
- Page Boutiques : indicateur de chargement au lieu du faux message vide.
- « Comment ça marche » : tous les blocs sont visibles sans défilement.
- Assistance : bloc « Aide intelligente » en haut, qui ouvre l'aide et permet de transmettre la conversation au support.
- Vérifié : 114 tests automatiques réussis sur 114 ; construction sans erreur ; visite sur téléphone (390 px) et ordinateur, connecté
  et non connecté : accueil, boutiques, panier, achats, compte, ma boutique, favoris, notifications, assistance, administration —
  aucun débordement horizontal ; question posée à l'aide, réponse reçue par AI Gateway, bouton « Transmettre au support » affiché.

### Growth Engine (Fondateur)
- Connexion avec **l'e-mail et le mot de passe du compte Fondateur**. Si le Founder Center est déjà ouvert sur l'appareil, l'accès
  s'ouvre tout seul. Seul le fondateur principal est accepté ; l'ancien mot de passe séparé reste possible en secours.
- La session est conservée après un rechargement ; « Déconnexion » déconnecte vraiment.
- Page simplifiée : trois chiffres, deux onglets (Articles, Telegram), un bloc par action. Le diagnostic technique n'apparaît que
  s'il manque quelque chose.
- Vérifié : test automatique de connexion étendu (compte fondateur accepté, autre compte refusé, session invalide refusée) ;
  essai réel dans un navigateur avec le compte Fondateur : mauvais mot de passe refusé avec un message clair, bon mot de passe
  accepté, session gardée après rechargement, déconnexion effective. Dans cet essai, le contrôle « est-ce bien le fondateur » était
  fait par un remplaçant de test ; le contrôle réel utilise le code du Founder Center et ne peut être essayé qu'une fois en ligne.

### Espace Membres
- Un seul jeu d'icônes au trait dans le menu, l'en-tête, la barre du bas et les tuiles de l'accueil.
- Titre de page plus compact ; le logo répété à côté du titre et le titre répété dans le premier bloc sont retirés.
- Support : nouveau bloc « Aide intelligente ». Le membre pose sa question, la réponse vient des informations de l'application
  (présentation officielle et tarifs des Pass lus en direct), et « Transmettre au support » envoie la conversation dans la Discussion
  avec l'équipe.
- Vérifié : 111 tests automatiques réussis ; les 4 autres ne peuvent pas démarrer ici (dépendance `firebase-admin` non installée
  dans cet environnement, comme aux passes précédentes). Visite connectée des 26 rubriques sur téléphone, aucun débordement.
  Question « Combien coûte le Pass VIP et comment retirer mes gains ? » : réponse correcte (5 000 FCFA, Portefeuille).
  La transmission au support n'a pas été déclenchée, pour ne pas créer de faux ticket dans les données réelles.

### Espace Fondateur
- « Applications MSDN » et « Growth Engine » sont rangés en bas du menu ; plus rien ne flotte sur les écrans.
- Sur téléphone : en-tête réduit aux boutons utiles (le titre est déjà dans la page), tableaux qui défilent horizontalement au lieu d'être écrasés.
- Vérifié : 36 tests automatiques réussis (2 autres bloqués par la même dépendance absente) ; visite connectée des 55 rubriques.

## 3. Ce qui n'a pas été fait

- **AI Manager** : seule la page de connexion a été vue ; ses rubriques internes n'ont pas été redessinées dans cette passe.
- **Refonte complète écran par écran** : la boutique, Growth Engine et les éléments communs (menu, en-tête, titres, tableaux,
  aide) ont été refaits ; le contenu de chaque rubrique Membres et Fondateur garde sa mise en page actuelle, déjà cohérente.
- Pages publiques (accueil du site, CGU, aide…) : inchangées.
- Paiements, e-mails, Telegram, notifications : non essayés (identifiants de test absents).

## 4. À faire de ton côté

1. Mettre en ligne, dans cet ordre : `shop/MS_DIGITAL_SHOP` (`bun install && bun run build && npx wrangler deploy`),
   `security/msdn-project/member` puis `security/msdn-project/founder` (`npm ci && npx wrangler deploy`).
2. **Aide intelligente** : elle utilise AI Gateway quand la boutique tourne sur l'hébergement Lovable. Sur Cloudflare, la clé AI
   Gateway n'existe pas : l'aide répond alors avec les fournisseurs déjà configurés (Groq, Gemini, Cloudflare). L'aide des Membres
   passe par la boutique : il faut donc mettre la boutique en ligne avant ou en même temps que l'espace Membres.
3. **Changer le mot de passe du compte Fondateur** : il a été écrit dans le chat.

## 5. Fichiers modifiés

- Boutique : `src/components/shop/Catalog.tsx`, `ShopApp.tsx`, `CommunityViews.tsx`, `AssistantWidget.tsx`, `src/styles.css`,
  `src/lib/shop-ai.server.ts`, `src/routes/api/public/shop-ai.ts`.
- Fondateur : `src/growth-admin.js`, `scripts/test-growth-admin-login.mjs`, `public/fondateur/index.html`,
  `public/fondateur/assets/css/msdn-v2-founder.css`.
- Membres : `public/utilisateur/app.js`, `public/utilisateur/index.html`, `public/msdn-v2-system.css`, `public/sw.js`,
  13 pages publiques (numéro de version de la feuille de style).
