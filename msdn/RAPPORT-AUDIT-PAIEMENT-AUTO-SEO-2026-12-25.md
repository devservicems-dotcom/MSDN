# Rapport de correction — Paiements automatiques, suivi et référencement MSDN

Date : 25 décembre 2026  
Périmètre : archive MSDN contenant les huit Workers, MS CHOP et les applications associées.

## 1. Cause identifiée

Plusieurs parcours appelaient `window.open()` seulement après une opération asynchrone (`getIdToken()`, `fetch()` ou téléversement du média). Les navigateurs mobiles peuvent alors considérer l'ouverture comme une fenêtre intempestive et la bloquer. Dans le dépôt, ce défaut touchait notamment les dépôts du portefeuille, les campagnes, les achats d'e-books, la marketplace et les paiements hébergés MS CHOP.

## 2. Corrections apportées

- Ajout d'une réservation synchrone d'un onglet de paiement au clic de l'utilisateur, avant le premier `await`.
- Redirection de cet onglet uniquement après réception et validation du lien HTTPS du prestataire.
- Maintien d'un bouton explicite de secours quand le navigateur bloque les fenêtres secondaires ou si l'utilisateur ferme l'onglet.
- Ajout d'un accès « suivre / reprendre » pour les dépôts, campagnes, e-books et achats marketplace, ainsi que dans les cartes d'historique pour les paiements/dépôts/campagnes en attente.
- Dans MS CHOP, ajout d'un utilitaire partagé pour réserver, ouvrir et fermer proprement la fenêtre de paiement dans `PaymentPanel` et `CartView`. Le dialogue `HostedCheckout` garde son bouton manuel et le contrôle « J'ai payé ».
- Mise à jour des paramètres de version des scripts membre et suivi pour éviter qu'un ancien fichier JavaScript reste servi par cache.
- Ajout de tests de régression pour le pré-ouverture, les liens de reprise et les règles d'indexation du suivi.

Les abonnements/pass qui réservaient déjà une page de suivi avant la réponse du serveur ont été conservés.

## 3. Sécurité des paiements conservée

- Les liens MoneyFusion restent limités aux hôtes autorisés (`payin.moneyfusion.net`, `pay.moneyfusion.net`, `www.pay.moneyfusion.net`) et aux chemins de paiement reconnus.
- Les redirections doivent utiliser HTTPS et ne peuvent pas inclure d'identifiants intégrés dans l'URL.
- La page MSDN de suivi reste `noindex,nofollow` : ses références concernent des transactions privées et ne doivent pas apparaître dans Google.
- La page de suivi continue d'interroger le serveur. Une simple redirection ou un retour du navigateur ne marque jamais une commande comme payée ; la confirmation serveur auprès du prestataire reste requise.
- Aucune clé API, variable secrète, règle d'autorisation Firebase ou protection d'API n'a été supprimée.

## 4. Robots, anti-abus et indexation

L'archive contient déjà des règles de crawl publiques qui autorisent l'exploration des surfaces publiques par les moteurs de recherche :

- Le Worker Membres autorise les pages publiques et déclare les sitemaps du site et de la boutique. Les routes `/fn/`, `/api/`, les documents KYC et l'administration restent exclues.
- MS CHOP autorise `/shop/` et exclut les API, l'administration et les documents KYC.
- MS Agent Studio laisse explorer sa surface publique, tout en excluant les espaces authentifiés (tableau de bord, chat, agents, projets, paramètres et administration).
- Founder, AI Growth et AI Manager sont des outils internes. Leurs pages privées restent hors indexation.
- Les endpoints Delivery et Founder MCP sont des services, pas des pages publiques destinées à Google.

Les protections anti-abus ne doivent pas être retirées globalement pour obtenir l'indexation. Le module Cloudflare Turnstile présent dans le projet est destiné aux actions d'authentification `login` et `signup`; les défis de confiance d'appareil protègent également les opérations de compte. Ces protections ne doivent pas bloquer l'exploration des pages publiques.

Les paramètres WAF, Bot Fight Mode, Under Attack et les règles Managed Challenge du compte Cloudflare ne sont pas inclus dans le ZIP. Leur état réel ne peut donc pas être vérifié ou modifié depuis les seuls fichiers. Au besoin, faire une règle Cloudflare étroitement limitée aux robots vérifiés et aux requêtes GET/HEAD sur les pages publiques, sans contourner l'authentification, les limites de débit, les protections d'API ou Turnstile.

Google décide lui-même de l'indexation et du classement. Pour demander l'exploration, connecter la propriété `https://msdigitalnetwork.site` à Google Search Console, soumettre `https://msdigitalnetwork.site/sitemap.xml` et `https://msdigitalnetwork.site/shop/sitemap.xml`, puis inspecter les URL publiques prioritaires. Cela n'a pas été fait depuis cette archive et l'indexation ne peut pas être garantie.

## 5. Vérifications réalisées

Contrôles exécutés avec succès :

- Analyse syntaxique Node du fichier `member/public/utilisateur/app.js`.
- Tests membre : redirection et suivi, récupération de commande, prévention des doubles paiements, expiration 30 minutes, dépôt, e-books, marketplace, campagnes, providers MoneyFusion/KomiPay, état de paiement, et tests SEO.
- Tests MS CHOP : statut KomiPay, parcours de réparation, partage produit, commissions, types de produits/services, achats invités d'e-books, métadonnées SEO et ticketing.
- Transpilation syntaxique TypeScript/TSX des quatre fichiers modifiés ou concernés (`payment-window.ts`, `PaymentPanel.tsx`, `CartView.tsx`, `HostedCheckout.tsx`).
- Vérification TypeScript stricte de `payment-window.ts`.

Limites de vérification :

- `npm run build` de MS CHOP n'a pas pu être exécuté : les dépendances ne sont pas installées dans cette archive (`vite: not found`).
- Le test SEO étendu `test-seo-2027.mjs` n'a pas pu se lancer, car le paquet `firebase-admin` manque dans l'environnement local. Le test SEO disponible `test-seo.mjs` a réussi.
- Pas de test de transaction réel avec MoneyFusion, car cela nécessite un environnement de test et des identifiants marchands.
- Pas de test de navigateur réel sur Android et pas de déploiement Cloudflare effectué.

## 6. Après extraction

Installer les dépendances dans le dossier MS CHOP avant de lancer `npm run build` et `npm test`. Déployer ensuite les Workers selon leurs configurations respectives, sans écraser les secrets et variables existants. Après déploiement, tester un paiement réel de faible montant uniquement dans l'environnement adapté, vérifier le retour automatique vers MSDN, fermer volontairement l'onglet prestataire pour contrôler le bouton de reprise, puis confirmer le statut depuis le serveur.
