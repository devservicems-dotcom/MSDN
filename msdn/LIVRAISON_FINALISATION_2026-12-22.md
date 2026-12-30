# MS DIGITAL NETWORK — Livraison de finalisation du 22/12/2026

Ce document remplace les anciens rapports pour cette passe. Il contient : ce qui a changé, le guide
d'installation et de déploiement, la liste des variables et secrets, le rapport des tests et les limites restantes.

## 1. Ce qui a changé dans cette passe

### MS Live (masqué tant qu'il n'est pas validé)
- Retiré de l'accueil public, de l'accueil membre et du menu membre.
- Le module reste dans le projet et reste gérable dans le Centre Fondateur (rubrique « MS Live & classement »).
- Nouveau panneau « Visibilité de MS Live côté membres » : l'ouverture exige de cocher les cinq validations
  (streaming, cadeaux virtuels, paiements, sécurité, modération). Seul le fondateur principal peut ouvrir ou refermer.
- Contrôle côté serveur : jetons de live et cadeaux refusés (403 `MS_LIVE_CLOSED`) tant que le service est fermé ;
  les règles Firebase refusent aussi l'écriture d'un live.

### Paiements et abonnements
- « Reprendre / suivre mon paiement » retrouve la transaction existante par sa référence et rouvre son lien :
  aucun nouveau paiement n'est créé.
- Les logos de moyens de paiement des cartes d'abonnement ne sont plus statiques : seuls les moyens réellement
  actifs côté serveur sont affichés (MoneyFusion, MyNITA et AmanaTa via KomiPay, numéros +227).
- Page de suivi : actions finales claires (payé → « Voir mon abonnement » ; échoué/expiré → nouvelle tentative
  avec confirmation).
- Un abonnement n'est activé que par la confirmation serveur (webhook ou vérification), jamais par l'interface.

### Retraits
- Règles en place et vérifiées par les tests : MSDN Niger minimum 2 000 FCFA, vendeur MS CHOP minimum 1 000 FCFA,
  commission 10 %. Montant demandé, frais et montant net affichés avant validation.
- Correction d'un doublon d'unité (« FCFA FCFA »).

### Boutiques / MS CHOP
- Confidentialité : le compteur de ventes n'est plus écrit sur la fiche produit publique (elle est lisible par tous) ;
  un ancien compteur est retiré à la prochaine vente du produit. Le vendeur garde ses ventes dans ses commandes privées.
- Correction : le propriétaire réel d'une boutique n'était pas reconnu lors de la publication d'un produit
  (champ `ownerUid` ignoré).
- 3 erreurs de typage corrigées (vérification TypeScript maintenant propre).

### Centre Fondateur
- Barre supérieure refaite (bleu nuit, liseré doré, boutons non déformés sur téléphone).
- Cases à cocher, marges basses et fenêtres corrigées sur téléphone.
- La vue générale ne se bloque plus si une donnée manque ; les messages techniques bruts sont remplacés par un
  message clair.
- Le Centre Fondateur n'est plus proposé à Google (noindex, en-tête X-Robots-Tag, retiré du sitemap).

### Design
- Couche commune « finalisation » (bleu nuit, bleu MSDN, or) sur les pages Membres et Fondateur, zones sûres des
  téléphones, navigation basse, états de chargement / erreur / succès / vide.
- Accent doré ajouté à Agent Studio et Growth ; page de connexion Agent Studio corrigée sur petit écran (débordement).

### Vidéos et SEO
- Trois vidéos de présentation de 25 secondes (MSDN, MS CHOP, Agent Studio) avec miniature, sous-titres français,
  transcription et solution de secours si la vidéo ne charge pas ; données structurées VideoObject.
  Pages : accueil, À propos, Applications, Conseils, présentation MS CHOP (`/shop/?vue=apropos`), accueil Agent Studio.
- Les vidéos sont des diapositives animées sans voix, fabriquées par `tools-build/build-presentation-videos.py`
  (textes modifiables dans ce fichier, puis relancer le script).

### Application installable
- PWA : écran de lancement bleu nuit, versions de cache renouvelées pour que les téléphones reçoivent la mise à jour.
- APK Android : 6 fichiers compilés et signés (voir section 5).

## 2. Installation et vérification locale

Prérequis : Node.js 24.12 ou plus récent, npm, bun.

```bash
# dans chaque dossier d'application
cd security/msdn-project/member && npm ci
cd ../founder && npm ci
cd ../growth-app/MSDN_AI_GROWTH && bun install
cd ../../../../shop/MS_DIGITAL_SHOP && bun install
cd agent-studio && bun install
# puis, à la racine du paquet
bash VERIFIER_TOUT.sh
```
`VERIFIER_TOUT.sh` lance tous les builds et tous les tests, un par un, et écrit `rapport-tests/resultats.tsv`.

## 3. Déploiement

1. Sauvegarde avant tout (retour arrière) : exporter la base Firebase (console Firebase → Realtime Database →
   Exporter au format JSON) et noter la version actuelle de chaque Worker (`npx wrangler deployments list`).
2. `npx wrangler login` puis, à la racine : `bash DEPLOIEMENT_WRANGLER.sh` (conserve les variables et secrets
   Cloudflare existants avec `--keep-vars`).
3. Publier les règles Firebase : fichier `security/msdn-project/member/database.rules.json`
   (identique dans `founder/` et `shop/MS_DIGITAL_SHOP/firebase/`).
4. Retour arrière : `npx wrangler rollback` dans le dossier du Worker concerné ; réimporter l'export Firebase si besoin.
5. Après déploiement : ouvrir le Centre Fondateur → MS Live → vérifier « Masqué pour les membres ».

## 4. Variables et secrets à configurer (noms uniquement)

Aucune valeur secrète n'est dans le paquet. Les secrets se définissent avec `npx wrangler secret put NOM`.
Les fichiers `.env.example` de `member/` et `founder/` détaillent chaque nom.

- **Membres** : ADMIN_UID, FOUNDER_UID, FOUNDER_OWNER_UID, FIREBASE_DATABASE_URL, FIREBASE_SERVICE_ACCOUNT_JSON,
  SITE_URL, MSDN_ALLOWED_ORIGINS, CANONICAL_REDIRECT, DEVICE_TRUST_ENFORCE, MONEYFUSION_API_URL,
  KOMIPAY_API_KEY, KOMIPAY_LOGIN, KOMIPAY_PASSWORD, KOMIPAY_KEYPASS, KOMIPAY_ENV, KOMIPAY_GATEWAY_ENABLED,
  KOMIPAY_ALLOW_SANDBOX, KOMIPAY_REDIRECT_HOSTS, KOMIPAY_LIVE_BASE_URL, KOMIPAY_LIVE_TOKEN_URL,
  KOMIPAY_SANDBOX_BASE_URL, KOMIPAY_SANDBOX_TOKEN_URL, CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY,
  CLOUDINARY_API_SECRET, AGORA_APP_ID, AGORA_APP_CERTIFICATE, CHARIOW_API_KEY, VAPID_PUBLIC_KEY,
  VAPID_PRIVATE_KEY, VAPID_SUBJECT, MEMBER_TOTP_ENCRYPTION_KEY, SETTINGS_ENCRYPTION_KEY,
  GMAIL_TOKEN_ENCRYPTION_KEY, GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, GOOGLE_DRIVE_CLIENT_ID,
  GOOGLE_DRIVE_CLIENT_SECRET, GOOGLE_DRIVE_REDIRECT_URI, MAIL_SEND_AS, TELEGRAM_BOT_TOKEN, TELEGRAM_BOT_USERNAME,
  TELEGRAM_WEBHOOK_SECRET, GEMINI_API_KEY(S) et modèles, GROQ_API_KEY, GROQ_MODEL, XAI_API_KEY, XAI_MODEL.
- **Fondateur** : les mêmes clés Firebase, KomiPay, Cloudinary, Agora, VAPID (même paire que Membres), IA, plus
  FOUNDER_ALLOWED_ORIGIN, FOUNDER_URL, FOUNDER_OWNER_NAME, FOUNDER_TOTP_SECRET, FOUNDER_DELETE_CODE_HASH,
  GROWTH_ADMIN_PASSWORD, GROWTH_SESSION_SECRET, MSDN_WORKER_INTERNAL_TOKEN, MSDN_MEMBER_URL, MSDN_SHOP_URL,
  MSDN_DELIVERY_URL, TELEGRAM_CHAT_ID, WHATSAPP_ACCESS_TOKEN, WHATSAPP_APP_SECRET, WHATSAPP_PHONE_NUMBER_ID,
  WHATSAPP_VERIFY_TOKEN, AI_STUDIO_DAILY_MEDIA_LIMIT_FOUNDER.
- **Agent Studio** : APP_ORIGIN, MSDN_FIREBASE_PROJECT_ID, MSDN_FIREBASE_WEB_API_KEY, CLOUDINARY_CLOUD_NAME,
  CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET ; liaisons D1 `DB` et R2 `FILES` (voir `.dev.vars.example`).
- **AI Manager** : GEMINI_API_KEY, GEMINI_MODEL, GROQ_API_KEY, GROQ_MODEL, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID,
  TELEGRAM_WEBHOOK_SECRET, GOOGLE_DRIVE_FOLDER_ID, GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON ; liaisons FOUNDER et MEMBER.
- **Growth** : liaisons D1 `DB` et R2 `GROWTH_ASSETS_BUCKET` (voir `wrangler.toml`).
- **Delivery** : liaisons de service MEMBER et SHOP. **Founder MCP** : FOUNDER_API_BASE_URL, MEMBER_API_BASE_URL.
- **MS CHOP** : variables existantes conservées sur Cloudflare (`keep_vars = true`).

## 5. Application téléchargeable

- **PWA** : ouvrir le site dans Chrome sur Android → menu → « Installer l'application ». Chaque application a son
  manifeste, ses icônes (dont icône adaptative) et son écran de lancement. Les mises à jour arrivent seules à
  l'ouverture suivante (réseau d'abord, aucun cache persistant des pages).
- **APK Android** (version 1.1.0) : MSDN-Membres, MSDN-Fondateur, MS-CHOP-Boutique, MSDN-Delivery-Livreur,
  MS-Agent-Studio, MSDN-Gestionnaire-IA. Chaque APK ouvre l'application en ligne en plein écran (envoi de fichiers,
  caméra, micro, localisation, liens externes, écran hors connexion).
  Installation : copier le fichier sur le téléphone, l'ouvrir, autoriser « Installer des applications inconnues ».
- Recompiler : `ANDROID_SDK=... KEYSTORE=... KEYSTORE_PASS=... VERSION_NAME=1.2.0 VERSION_CODE=3 bash android/build-apks.sh sortie/`
  (JDK 17, Android SDK build-tools 34 + platform 34, Python + Pillow).
- **Clé de signature** : livrée à part (dossier `signature`), avec son mot de passe. À conserver en lieu sûr et à ne
  jamais publier : toute mise à jour future d'un APK doit être signée avec cette même clé. Si un ancien APK signé
  avec une autre clé est déjà installé, il faut le désinstaller une fois avant d'installer celui-ci.

## 6. Rapport des tests

### Tests automatiques — `bash VERIFIER_TOUT.sh` : 219 réussis, 0 échoué
Détail ligne par ligne dans `rapport-tests/resultats.tsv`, journaux dans `rapport-tests/logs/`.
Couvre : build de chaque application (Membres, Fondateur, MS CHOP, Agent Studio, Growth), syntaxe de Delivery,
Founder MCP et AI Manager, règles Firebase, permissions Fondateur côté serveur, paiements MoneyFusion et KomiPay
(création, reprise, webhooks, statuts), abonnements, retraits et commissions, confidentialité boutique, SEO,
PWA, MS Live masqué.
Une quinzaine de tests existants ont été mis à jour parce qu'ils vérifiaient d'anciens textes, chemins ou numéros de version.

### Tests dans un navigateur (serveurs locaux, données de démonstration)
| Test | Résultat |
|---|---|
| Espace Membres : 26 pages × téléphone 360 px, tablette, ordinateur (78 passages) | 78 OK, 0 débordement, 0 erreur |
| Espace Membres : 18 vérifications de parcours (menu, abonnement, reprise de paiement, affichage montant, frais et net d’un retrait, MS Live absent, moyens de paiement actifs/inactifs) | 18 OK |
| Centre Fondateur : 60 rubriques × 3 tailles (180 passages) | 180 OK |
| Pages publiques Membres, MS CHOP, Agent Studio, Growth × 4 tailles | OK (débordement Agent Studio /auth à 360 px corrigé puis revérifié) |
| Vidéos : lecture, 7 sous-titres chargés, miniature, secours quand la vidéo est bloquée (Membres ×4 pages, MS CHOP, Agent Studio ; téléphone et ordinateur) | OK |
| APK : 6 fichiers compilés, signature v1/v2/v3 vérifiée, nom de paquet et libellé contrôlés | OK |

### Non testé ou échoué
| Test | État |
|---|---|
| Connexion avec le compte de test (e-mail fourni + code 581143) | **Échec** : Firebase répond « e-mail ou mot de passe incorrect ». Le code à 6 chiffres n'est pas le mot de passe du compte. Aucun test n'a donc été fait sur le vrai compte : ni abonnement, ni portefeuille, ni retrait. Aucune donnée réelle n'a été lue ni modifiée. |
| Paiement réel MoneyFusion, KomiPay, MyNITA, AmanaTa, OTP et webhooks en production | Non testé (aucun paiement réel autorisé, pas de clés). Vérifié par les tests automatiques avec des réponses simulées. |
| Streaming MS Live, cadeaux, modération en conditions réelles | Non testé ; le service reste fermé. |
| APK lancé sur un vrai téléphone ou un émulateur | Non testé (pas d'appareil ici). Seules la compilation et la signature sont vérifiées. |
| Installation PWA sur un vrai téléphone, notifications push réelles | Non testé ; manifestes, icônes et service workers vérifiés par test automatique. |
| AI Manager en local | Non lancé (exige un jeton Cloudflare) ; syntaxe et tests automatiques OK. |
| Core Web Vitals mesurés sur le site en ligne, indexation Google | Non mesurés (site non déployé depuis ici). |

## 7. Limites restantes

- Rien n'a été déployé : le site en ligne n'a pas changé tant que le paquet n'est pas déployé.
- Le design a été unifié par une couche commune et des corrections ciblées ; les écrans n'ont pas tous été
  redessinés un par un. MS CHOP et Growth avaient déjà l'identité bleu nuit et n'ont reçu que des retouches.
- Les vidéos sont des diapositives animées sans voix ni tournage réel.
- MyNITA et AmanaTa passent par KomiPay et n'apparaissent que si KomiPay est actif et configuré côté serveur.
- Les anciens compteurs de ventes déjà enregistrés sur des fiches produits restent lisibles jusqu'à la prochaine
  vente du produit ; pour un nettoyage immédiat, supprimer le champ `soldCount` sous `msdn/v3/shop/products/*`.
- Le Centre Fondateur était auparavant indexable ; il est maintenant hors index, conformément à la demande.
- L'Espace Membres charge encore 64 feuilles de style ; leur regroupement améliorerait la vitesse mais n'a pas été
  fait pour ne pas risquer de régression.
