# MSDN — Messagerie professionnelle, sécurité et corrections (5 décembre 2026, 2ᵉ mise à jour)

Archive complète des 5 applications. Aucune fonctionnalité supprimée ; Firebase Authentication (e-mail + mot de passe) et Realtime Database sont conservés.

## 1. Ce que l'audit a trouvé

| Sujet | État constaté dans le ZIP |
|---|---|
| Envoi des e-mails | Gmail API (OAuth, portée `gmail.send`) dans les 3 applications : `member/server/_gmail-sender.js`, `founder/server/founder/_mail.mjs`, `shop/src/lib/shop-mail.server.ts`. Jeton de renouvellement chiffré (AES-256-GCM) dans Firebase, déchiffré côté serveur uniquement. |
| Expéditeur | Toujours `MS DIGITAL NETWORK <msdigitalnetworkofficiel@gmail.com>`, **sans adresse de réponse**. |
| E-mails de compte Membres | `member/server/auth-email.js` : liens d'action Firebase Admin, gabarit MSDN, limites anti-abus, pas de « envoyé » si Gmail refuse. Côté navigateur : `sendPremiumAuthEmail()` dans `utilisateur/app.js`. |
| E-mails de compte Boutique | `AuthScreen.tsx` appelait directement Firebase : e-mail au format Firebase, et « E-mail envoyé » pouvait s'afficher même après un échec de vérification. |
| KomiPay (code OTP) | Membres : la page de suivi n'affichait qu'un bouton, aucune redirection automatique. Boutique : le lien OTP était **supprimé** s'il n'était pas sur komipay.com (la page OTP est souvent celle de la banque) et la page était chargée dans un cadre intégré que les banques bloquent. |
| Monetag | Zone 12372012 présente sur 7 pages Membres/Fondateur ; absente de la boutique et de 12 pages publiques. |
| Secrets | Aucune clé privée, secret OAuth ou jeton dans l'archive ni dans le JavaScript public. |
| Netlify | Aucune fonction Netlify active ; tout passe par Cloudflare Workers. |

## 2. Ce qui a été modifié

### E-mails (les 3 applications, même méthode)
- Nouveau module d'identité d'expéditeur, identique partout : `member/server/_mail-identity.js`, `founder/server/founder/_mail-identity.mjs`, `shop/src/lib/mail-identity.ts`.

| Rôle | Nom affiché | Adresse | Répondre à | Utilisé pour |
|---|---|---|---|---|
| `noreply` | MS DIGITAL NETWORK | noreply@msdigitalnetwork.site | support@msdigitalnetwork.site | vérification, mot de passe, reçus, livraison d'e-books, alertes d'appareil, e-mails boutique |
| `officiel` | MS DIGITAL NETWORK OFFICIEL | officiel@msdigitalnetwork.site | officiel@msdigitalnetwork.site | invitations d'équipe, communications officielles |
| `support` | SUPPORT MS DIGITAL NETWORK | support@msdigitalnetwork.site | support@msdigitalnetwork.site | assistance |

- **Reply-To** est maintenant présent sur tous les e-mails : une réponse d'utilisateur arrive à `support@` (ou `officiel@`).
- **From** : l'adresse professionnelle n'est écrite que pour les rôles listés dans la variable `MAIL_SEND_AS`. Tant que l'alias n'est pas validé dans Gmail, `From` reste la boîte Gmail réelle : aucune identité n'est falsifiée.
- `Auto-Submitted: auto-generated` sur les notifications automatiques ; `List-Unsubscribe` disponible pour les envois promotionnels (`unsubscribe: true`).
- `Sender` et `Return-Path` ne sont pas écrits : Gmail les fixe lui-même et ignore toute valeur fournie par l'API.
- Liens et logo des e-mails passés sur `msdigitalnetwork.site` (repli automatique vers l'ancienne adresse si le domaine n'est pas encore autorisé dans Firebase).
- **Boutique** : création de compte, renvoi de vérification et mot de passe oublié passent par le même service que l'espace membre (`/fn/auth-email`, paramètre `app: "shop"`, retour vers `/shop/`). Gabarit MSDN au lieu du format Firebase. Si ce service ne répond pas, l'e-mail standard Firebase part à la place ; si rien n'est parti, un message d'échec s'affiche.
- Adresse d'assistance affichée dans l'espace membre et le Centre Fondateur : `support@msdigitalnetwork.site` à la place de l'adresse Gmail.

### KomiPay — page du code OTP
- Membres (`utilisateur/paiement.js`) : redirection automatique vers la page OTP après 2,5 s, une seule fois par commande ; le bouton reste disponible.
- Boutique : le lien OTP de la banque n'est plus écarté (`safeCardAuthRedirect`), le cadre intégré est remplacé par une redirection automatique (4 s, annulable) et un bouton « Saisir mon code OTP ». Au retour, la boutique ouvre « Mes achats ».

### Boutique — affichage
- Badge bleu retiré de la petite photo de profil en haut (il reste sur les fiches boutiques vérifiées).
- Lien WhatsApp des boutiques : un numéro local à 8 chiffres reçoit l'indicatif 227 (le lien était invalide).
- Page d'une boutique : titre « Produits de la boutique » et message quand aucun produit n'est en vente ; fond d'attente sous la bannière.

### Publicité
- Monetag (zone 12372012) ajouté dans la boutique et sur 12 pages publiques (À propos, Aide, CGU, Mentions légales, Conseils). Toujours absent du suivi de paiement, des consoles Fondateur et AI Manager.

## 3. Gmail API et adresses professionnelles : ce qui est possible

- Gmail API envoie légitimement avec une adresse professionnelle **uniquement** si elle est validée dans Gmail comme « Envoyer des e-mails en tant que ». Sinon Gmail remplace `From` par l'adresse du compte.
- **Limite à connaître** : avec un compte Gmail gratuit, le message part des serveurs de Gmail et porte la signature DKIM de gmail.com, pas celle de msdigitalnetwork.site. L'alignement DMARC du domaine n'est donc pas garanti et certains clients affichent « via gmail.com ». Gardez DMARC en `p=none` dans cette configuration.
- Pour un alignement complet (SPF + DKIM du domaine) sans changer le code : Google Workspace sur msdigitalnetwork.site (la même Gmail API fonctionne, DKIM du domaine activable). C'est la seule option compatible avec « Gmail API, sans Brevo ».
- Cloudflare Email Routing ne fait que **recevoir et transférer**. Ce n'est ni une boîte de réception ni un serveur d'envoi.

## 4. Configuration à faire de votre côté (rien de ceci n'a été fait à votre place)

### A. Cloudflare — réception
1. Cloudflare → msdigitalnetwork.site → **E-mail → Email Routing → Activer**. Cloudflare propose d'ajouter lui-même les enregistrements MX et SPF : acceptez-les tels qu'affichés.
2. **Adresses de destination** → ajouter `msdigitalnetworkofficiel@gmail.com` → cliquer le lien de confirmation reçu dans Gmail.
3. **Règles de routage** → créer 3 adresses personnalisées, action « Envoyer à » la boîte Gmail : `support@`, `officiel@`, `noreply@`.
4. **DNS → Enregistrements**, vérifier :
   - MX : uniquement ceux de Cloudflare Email Routing. Avant de supprimer un MX existant, vérifiez qu'aucune autre boîte ne reçoit de courrier sur ce domaine.
   - SPF : **un seul** enregistrement TXT commençant par `v=spf1`. S'il en existe déjà un, fusionnez au lieu d'en créer un second. Avec l'envoi par Gmail : `v=spf1 include:_spf.mx.cloudflare.net include:_spf.google.com ~all`.
   - DMARC : TXT sur `_dmarc` → `v=DMARC1; p=none; rua=mailto:support@msdigitalnetwork.site`.
   - DKIM : aucun à créer avec Gmail gratuit ; avec Google Workspace, la clé est fournie dans la console d'administration Google.

### B. Gmail — « Envoyer des e-mails en tant que » (après l'étape A)
1. Compte Google → Sécurité → activer la validation en deux étapes → **Mots de passe des applications** → créer un mot de passe « MSDN ».
2. Gmail → ⚙ → Voir tous les paramètres → **Comptes et importation** → « Envoyer des e-mails en tant que » → **Ajouter une autre adresse e-mail**.
3. Nom : `MS DIGITAL NETWORK OFFICIEL`, adresse : `officiel@msdigitalnetwork.site`. Serveur SMTP : `smtp.gmail.com`, port `587`, TLS, utilisateur : `msdigitalnetworkofficiel@gmail.com`, mot de passe : celui de l'étape 1.
4. Gmail envoie un code à `officiel@…` ; il arrive dans la même boîte grâce à Cloudflare. Saisissez-le.
5. Répétez pour `support@` et `noreply@`. Cochez « Répondre à partir de l'adresse à laquelle le message a été envoyé ».
6. Vous pouvez alors écrire et répondre à la main depuis `officiel@` dans Gmail (choix de l'expéditeur dans le champ « De »).

### C. Variable à ajouter sur les 3 Workers (seulement après l'étape B)
`MAIL_SEND_AS` = `noreply,officiel,support` (ou `all`) sur `msdn-membres`, `msdn-fondateur` et `ms-chop` : Cloudflare → Workers → (worker) → Paramètres → Variables et secrets. Sans cette variable, tout continue de fonctionner avec la boîte Gmail en expéditeur et les adresses professionnelles en réponse.

### D. Firebase
- Authentication → Paramètres → **Domaines autorisés** → ajouter `msdigitalnetwork.site`.
- Centre Fondateur → Paramètres → « E-mail de support » : mettre `support@msdigitalnetwork.site` (cette valeur enregistrée remplace celle par défaut).

## 5. Variables d'environnement (côté serveur uniquement, jamais dans le chat ni dans le code)

| Variable | Workers | Rôle |
|---|---|---|
| `FIREBASE_SERVICE_ACCOUNT_JSON`, `FIREBASE_DATABASE_URL` | membres, fondateur, ms-chop | Firebase Admin |
| `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` | membres, fondateur, ms-chop | client OAuth Gmail (même paire partout) |
| `GMAIL_TOKEN_ENCRYPTION_KEY` | membres, fondateur, ms-chop | déchiffrement du jeton Gmail (même valeur partout) |
| `MAIL_SEND_AS` *(nouveau, facultatif)* | membres, fondateur, ms-chop | rôles dont l'alias Gmail est validé |
| `MSDN_ALLOWED_ORIGINS` *(facultatif)* | membres | origines supplémentaires autorisées |
| `KOMIPAY_*`, `SETTINGS_ENCRYPTION_KEY`, `CLOUDINARY_*` | inchangés | voir rapports précédents |

## 6. Déploiement
```
cd security/msdn-project/member   && npm install && npx wrangler deploy
cd security/msdn-project/founder  && npm install && npx wrangler deploy
cd security/msdn-project/founder-mcp      && npx wrangler deploy
cd security/msdn-project/msdn-ai-manager  && npx wrangler deploy
cd shop/MS_DIGITAL_SHOP && bun install && bun run build && npx wrangler deploy
```
Déployez Membres avant la boutique (la boutique utilise son service d'e-mails).

## 7. Tests

**Réellement effectués ici**
- Boutique : construction réussie, contrôle de types sans erreur, 88 tests sur 88 (6 nouveaux : expéditeurs, lien OTP, lien WhatsApp), contrôle qualité sans nouvelle remarque (17 remarques anciennes sur `scripts/prepare-shop-assets.mjs`).
- Membres : 96 scripts réussis / 18 en échec ; les 18 échecs existaient à l'identique avant (comparaison avec l'archive d'origine). Nouveau `scripts/test-mail-identity.mjs`. Fondateur : 31 / 8, identique à avant.
- Boutique ouverte en local sur écran de téléphone (390 px) : accueil et page d'une boutique réelle affichés sans débordement, Monetag chargé, aucune erreur de page.
- Recherche de secrets dans l'archive : aucun.

**Non effectués (impossibles sans vos secrets et vos comptes)**
1. Création d'un compte réel et réception de l'e-mail dans Gmail.
2. Affichage de l'adresse professionnelle chez le destinataire.
3. Clic sur le lien de vérification et sur le lien de réinitialisation.
4. Réception d'une réponse à `support@msdigitalnetwork.site`.
5. Envoi d'un message officiel depuis `officiel@`.
6. Résultats SPF / DKIM / DMARC (dans Gmail : ⋮ → « Afficher l'original »).
7. Paiement KomiPay réel par carte avec code OTP, dans Membres et dans la boutique.
8. Comportement après déploiement.

## 8. Délivrabilité : ce qui compte
Personne ne peut garantir l'arrivée en boîte principale. Ce qui pèse : SPF/DKIM/DMARC cohérents, un nom d'expéditeur stable, une adresse de réponse qui fonctionne, peu de rebonds et de signalements, un volume régulier (Gmail gratuit plafonne autour de 500 destinataires par jour), des liens vers votre propre domaine, et pas d'envoi promotionnel sans désinscription. Les limites déjà en place : 3 e-mails de vérification ou de réinitialisation par compte et 10 par adresse IP toutes les 15 minutes, 1 message de bienvenue par jour.

---

# 3ᵉ mise à jour (5 décembre 2026) — KomiPay « référence et réponse vides », affichage 2027, référencement

## KomiPay : référence et réponse vides
- **Constat** : le serveur lisait la réponse KomiPay de façon stricte. Une réponse précédée d'une marque d'ordre d'octets ou d'un avertissement du serveur KomiPay, encodée deux fois, ou dont `dataTransaction` arrive sous forme de texte, était traitée comme vide : la référence et la page du code OTP étaient perdues.
- **Correction (Membres)** : lecture tolérante `parseProviderBody` / `readProviderJson` dans `member/server/_komipay-response.js`, utilisée pour le jeton, le chiffrement du CVV, le paiement et le suivi (`payment-initiate.js`, `payment-status.js`, `payment-gateway.js`, `guest-checkout.js`, `guest-status.js`, `_guest-market.js`). Les références contenant `/ + = # @` sont acceptées.
- **Correction (boutique)** : même lecture dans `shop/src/lib/provider-body.ts` ; si KomiPay ne renvoie ni référence, ni page OTP, ni état, la boutique affiche un message clair au lieu d'un écran « en attente » sans bouton.
- **Diagnostic** : la page de suivi indique la taille de la réponse reçue. « réponse de 0 caractère » signifie que KomiPay n'a rien renvoyé du tout.
- **Limite** : si KomiPay renvoie réellement 0 caractère, aucune correction côté MSDN ne peut créer la référence. Il faut alors demander à KomiPay : (1) le paiement par carte est-il activé sur le compte Live, (2) le passe-clé (keypass) est-il valide, (3) que montre leur journal pour la trace et l'heure affichées dans le diagnostic.
- **Non testé** : aucun paiement réel n'a été fait (pas d'identifiants KomiPay dans cet environnement).

## Affichage
- Nouvelle couche `msdn-modern-2027.css`, chargée en dernier sur 22 pages (Membres, Fondateur, AI Manager, pages publiques) : arrondis et ombres unifiés, retour tactile des boutons, halo de focus, champs à 16 px (plus de zoom sur iPhone), fenêtres au fond flouté, tableaux à en-tête fixe, pages d'information en cartes avec menu en pastilles, barres de défilement fines, respect de « réduire les animations ».
- Boutique : même finition dans `src/styles.css`.
- Aucune couleur de thème, grille ou fonctionnalité modifiée. Cache de l'app Membres renouvelé (`msdn-v150-interface-2027`).
- **Non vérifié à l'écran** : les écrans après connexion (pas de compte de test). Vérifiés : accueil, connexion Membres, connexion Fondateur, AI Manager, Aide, suivi de paiement, sur écran de téléphone, sans débordement.

## Référencement
- Titres ramenés sous 65 caractères : À propos, Conseils et les 3 guides ; descriptions sous 160 caractères : accueil, guide « Vendre ». Le titre de l'accueil est conservé.
- Aide et Applications : titres et descriptions plus précis, données structurées (WebPage / CollectionPage + fil d'Ariane) ; fil d'Ariane sur À propos ; couleur de thème sur À propos et Aide.
- Images : décodage asynchrone, chargement différé hors première image, dimensions du logo (moins de sauts de page).

## Tests
- Membres : 101 réussis, 13 en échec — aucun nouveau (les 13 échouaient déjà). Nouveau : `scripts/test-komipay-tolerant-body.mjs`.
- Fondateur : 33 réussis, 5 en échec, tous antérieurs.
- Boutique : construction réussie, 93 tests sur 93 (5 nouveaux), vérification des types et du style sans remarque.
