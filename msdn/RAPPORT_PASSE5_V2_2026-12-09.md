# MS Digital Network — Rapport passe 5 / V2 (9 décembre 2026)

Base : `MSDN-FINAL-PASSE4-2026-12-07.zip`, audit détaillé du 9/12 et cahier de refonte V2.
**Rien n'a été mis en ligne. Aucune donnée réelle n'a été modifiée. Aucun secret n'est dans ce ZIP.**

## 1. Corrections réalisées et testées

| # | Problème (audit) | Correction | Preuve |
|---|---|---|---|
| 1 | P1 « Mon profil » proposait de modifier nom, pays, profession, présentation, refusés ensuite par Firebase | Ces champs s'affichent verrouillés (🔒) dès qu'ils sont remplis, avec explication et renvoi au Support pour une correction. Après création, l'enregistrement n'envoie plus que téléphone + photo (+ note facultative). Règles Firebase **inchangées**. Le compte Fondateur garde l'édition complète. | `test-profile-lock-support-48h` OK |
| 2 | P2 Marketing masqué du menu Membres | Rubrique remise dans le menu ; reste verrouillée 🔒 (Pass Starter/VIP) par la règle d'accès existante. | syntaxe + tests menu OK |
| 3 | P2 MS CHOP : Retour, actualisation, liens directs | Chaque écran important a une adresse stable (`?vue=panier`, `achats`, `compte`, `boutique`, `boutiques`, `favoris`, `notifications`, `assistance`, `apropos`, `admin`, `?produit=`, `?boutique=`). Bouton Retour/Suivant suivi, anciens liens conservés. Nouveau fichier `src/lib/shop-view-url.ts` + 4 tests. | Vitest 114/114, types OK, build OK, test navigateur (clic Panier → Retour → Suivant → actualisation) OK |
| 4 | Encart « PUBLICITÉ — Contenu sponsorisé » vide après chaque page | Rendu seulement si une annonce réelle est fournie (`window.MSDN_MEMBER_AD.html`). | code |
| 5 | Fondateur : Surveillance/Sauvegardes faisaient croire à une automatisation | Renommées « Journal de surveillance » et « Journal des sauvegardes ». | tests Fondateur OK |
| 6 | Fondateur : raccourcis flottants qui recouvrent l'écran | Masqués sur l'écran de connexion, panneau limité en hauteur, fermeture au clic extérieur, place réservée en bas de page, sur téléphone le bouton Growth Engine se cache quand Applications est ouvert. | test navigateur 360 px OK |
| 7 | Feuilles CSS sans `?v=` (cache) | Paramètre de version ajouté sur les pages publiques. Versions de cache app.js Membres/Fondateur et service worker relevées. | code |
| 8 | Design system V2 | Nouvelle couche commune `member/public/msdn-v2-system.css` chargée en dernier sur toutes les pages Membres : palette (bleu nuit, bleu électrique, doré), rayons, ombres, focus clavier visible, champs 16 px (pas de zoom Android), cibles tactiles 44 px, tableaux défilants sur mobile, animations réduites si demandé. Aucune ancienne feuille supprimée (consolidation progressive, comme demandé). | 360 px : aucune largeur dépassée sur Accueil, CGU, /utilisateur/ |
| 9 | Tests cassés / environnement | `.env.example` ajoutés (Membres et Fondateur), **noms seuls, aucune valeur**. Tests obsolètes mis à jour vers les chemins actuels (`/fondateur/sw.js`, `/fondateur/fn/ai-studio`, `/logo-msdn.png`, versions de cache génériques, règle de badge Partenaire actuelle, test V118 resserré, chemin de dossier corrigé). | voir §2 |

## 2. Résultats des tests (exécutés dans cette passe)

| Ensemble | Avant (audit) | Après |
|---|---|---|
| Membres `scripts/test-*.mjs` + smoke | 97/114 | **114/114** + smoke OK |
| Fondateur `scripts/test-*.mjs` + smoke | 29/36 | **36/36** + smoke OK |
| MS CHOP Vitest | non exécutés | **114/114** (21 fichiers) |
| MS CHOP typage + build | — | OK |
| Syntaxe JS/MJS | 375 | 433 fichiers, 0 erreur |

Les fichiers `smoke-founder.mjs` (copie dans Membres) et `smoke-member.mjs` (copie dans Fondateur) doivent être lancés depuis leur propre dossier ; ils y réussissent.

## 3. Non fait / non vérifiable sans accès (bloqué — accès requis)
- Paiements réels KomiPay, MoneyFusion, Chariow (webhooks, remboursements, escrow).
- E-mails Gmail, notifications push sur téléphone, Telegram, Google Drive, Cloudinary, IA.
- Growth Engine : connexion/session à tester après déploiement avec `GROWTH_ADMIN_PASSWORD` et `GROWTH_SESSION_SECRET` (voir `VARIABLES_CLOUDFLARE.md`). Intégration YouTube : non implémentée (nécessite un projet Google OAuth de la chaîne).
- Écrans Membres/Fondateur connectés : non vus avec un vrai compte.
- Refonte visuelle complète écran par écran de chaque module interne : la base commune est posée ; les écrans internes héritent des tokens mais n'ont pas tous été redessinés un par un.
- CGU, confidentialité, mentions légales : restent « à confirmer » par l'exploitant (durées, prestataires, consentement publicitaire). Le script publicitaire reste sur CGU/mentions (choix V120) et absent de la confidentialité et du suivi de paiement.

## 4. Secrets/variables attendus (noms seuls)
Voir `VARIABLES_CLOUDFLARE.md` et les nouveaux `security/msdn-project/member/.env.example` et `founder/.env.example`.

## 5. Déploiement et retour arrière
1. `cd shop/MS_DIGITAL_SHOP && bun install && bun run build && npx wrangler deploy`
2. `cd security/msdn-project/member && npm ci && npx wrangler deploy`
3. `cd security/msdn-project/founder && npm ci && npx wrangler deploy`
Aucune migration de base ni changement de règles Firebase dans cette passe.
Retour arrière : `npx wrangler rollback` dans chaque dossier, ou redéployer le ZIP passe 4.

## 6. Fichiers modifiés
- Membres : `public/utilisateur/app.js`, `public/utilisateur/index.html`, `public/msdn-v2-system.css` (nouveau), `public/sw.js`, 14 pages HTML publiques (lien CSS), `.env.example` (nouveau), 11 scripts de test.
- Fondateur : `public/fondateur/index.html`, `public/fondateur/assets/js/app.js`, `public/fondateur/assets/css/msdn-v2-founder.css` (nouveau), `.env.example` (nouveau), 5 scripts de test.
- Boutique : `src/components/shop/ShopApp.tsx`, `src/lib/shop-view-url.ts` (nouveau), `src/test/shop-view-url.test.ts` (nouveau), `AGENTS.md`.
- `security/msdn-project/AGENTS.md`, ce rapport.
