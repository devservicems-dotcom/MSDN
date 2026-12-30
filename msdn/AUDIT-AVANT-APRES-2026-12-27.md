# MS Digital Network — rapport d'audit avant / après (27 décembre 2026)

## 1. Ce qui a été fait, et ce qui ne l'a pas été

**Fait et testé** : audit du site en ligne (32 adresses, écran de téléphone), connexion avec le compte de test, correction du bouton Retour, vraie page 404, pages Contact / Tarifs / Remboursement / version anglaise, sitemap et redirections, stabilité visuelle de l'entrée de l'Espace Membres, deux corrections de la boutique, trois vidéos, un guide SEO, récupération de 5 fichiers abîmés dans le ZIP reçu.

**Pas fait** : rien n'est en ligne. Le site tourne sur votre compte Cloudflare et votre Firebase ; je n'y ai aucun accès. Les corrections sont dans le code et dans le ZIP livré ; elles deviennent visibles sur msdigitalnetwork.site seulement après votre déploiement (voir README). Les autres points non traités sont listés au § 6.

Correspondance des noms utilisés dans la demande : **MS BUILD** = MSDN Web Builder (`/builder`) ; **App Shop** = boutique MS CHOP (`/shop`).

Sauvegarde : le ZIP reçu est conservé tel quel (`SAUVEGARDE_AVANT_MODIFICATION_2026-12-26.zip`). Aucune donnée d'utilisateur n'a été modifiée ou supprimée : avec le compte de test, je n'ai fait que naviguer (aucun achat, retrait, message ni envoi de formulaire).

## 2. Méthode

- Navigateur automatisé, écran 390 × 844 (téléphone) puis 1280 de large (ordinateur). Pas de test sur de vrais appareils Android ou iPhone.
- Les vitesses sont mesurées depuis un centre de données en Europe, pas depuis un réseau mobile africain : elles sont **plus rapides que la réalité** et ne prouvent pas que l'objectif LCP < 2,5 s est atteint sur 4G. L'INP n'a pas été mesuré.
- « Après » = les fichiers corrigés servis localement, reliés à votre vrai serveur pour la connexion et les données.

## 3. Audit avant (site en ligne, 27-12-2026)

| Page | Problème constaté | Gravité | Correction |
|---|---|---|---|
| Espace Membres (connecté) | Le bouton Retour ramène toujours à l'Accueil : Formations → Portefeuille → Messages, puis Retour ×3 = Accueil, Accueil, Accueil. « Avancer » ne fonctionne pas. | Bloquant | Corrigé, testé (§ 4.1) |
| Espace Membres (connexion) | Retour depuis l'écran de connexion fait quitter l'espace (retour à `/`). | Important | Corrigé, testé |
| Toute adresse inexistante (`/contact`, `/tarifs`, `/faq`, `/en/`, faute de frappe…) | Réponse 404 **vide et sans type** : le navigateur lance le téléchargement d'un fichier vide au lieu d'afficher une page. | Bloquant | Corrigé (§ 4.2) ; à vérifier après déploiement |
| Contact, Tarifs, Remboursement | Pages absentes. | Important | Créées (§ 4.3) |
| Version anglaise, balises hreflang | Absentes. | Important | Page `/en/` + hreflang sur l'accueil. Le reste du site reste en français. |
| `/utilisateur/` (entrée) | La page « saute » au chargement : CLS 0,334 (objectif < 0,1), le bandeau de campagne pousse tout le contenu. | Important | Corrigé à partir de la 2ᵉ visite (CLS 0) ; 1ʳᵉ visite inchangée (§ 4.4) |
| `/utilisateur/` | 65 feuilles de style, 107 requêtes, 577 Ko de CSS. | Important | Non corrigé (§ 6) |
| `/applications/` | 1,6 Mo transférés pour une page avec 1 application. | Mineur | Non corrigé |
| Boutique, fiche produit (téléphone) | La bulle de l'assistant IA recouvre le bouton « Acheter maintenant ». | Important | Corrigé, testé (§ 4.5) |
| Boutique, menu visiteur | Pas d'entrée « Mes achats » avant connexion. | Mineur | Corrigé, testé |
| Boutique, catalogue | 3 e-books en ligne ; Formations, Services et Produits affichent « Aucun résultat ». | Important | Contenu : à vous (§ 7) |
| `/actualites` | Une ressource en 404 ; pas de données structurées sur la liste. | Mineur | Non corrigé (page générée par le serveur Growth) |
| `/fondateur/` | Feuille `founder-simple-2027c.css` refusée (type de fichier vide). | Mineur | Non corrigé |
| Textes | `llms.txt` dit « la carte bancaire n'est pas proposée », la page Aide parle de carte, CVV et KomiPay. | Important | À trancher par vous ; les nouvelles pages ne citent que le Mobile Money |
| Logo | Le « M » de `logo-transparent.png` est transparent : il paraît sombre et incomplet sur fond bleu nuit. | Mineur | Non corrigé |
| ZIP reçu | 6 fichiers abîmés. | Important | 5 récupérés depuis le site en ligne ; `agent-studio/public/icons/icon-512.png` reste abîmé |

Points sains constatés : toutes les pages du sitemap répondent 200, titres et descriptions uniques, adresses canoniques correctes, aucune balise noindex oubliée sur les pages publiques, 0 lien interne mort sur 29, aucun débordement horizontal, images avec texte alternatif, bouton Retour correct dans la boutique et dans Web Builder, prix visibles sans inscription dans la boutique.

## 4. Corrections et preuves

### 4.1 Bouton Retour (Espace Membres) — `workers/member/public/utilisateur/app.js`
Cause : à chaque Retour, le code remettait une fausse entrée d'historique et forçait l'écran Accueil. Désormais chaque écran crée une entrée d'historique ; Retour et Avancer (et donc le geste retour d'Android et d'iPhone, qui déclenche le même événement) affichent l'écran précédent sans recharger, et les champs déjà remplis sont remis (jamais les mots de passe).

| Test (compte de test, téléphone) | Avant (en ligne) | Après (code corrigé) |
|---|---|---|
| Retour depuis l'écran de connexion | quitte vers `/` | reste sur `/utilisateur/` |
| Formations → Portefeuille → Messages, Retour ×3 | Accueil, Accueil, Accueil | Portefeuille, Formations, Accueil |
| Avancer | Accueil | Formations |
| Texte saisi dans Support, aller sur Formations, Retour | perdu (retour à l'Accueil) | texte conservé |
| Rechargements de page pendant le test | 0 | 0 |

Test automatique ajouté : `workers/member/scripts/test-back-navigation.mjs`. Non testé : vrais téléphones ; fenêtres ouvertes par-dessus un écran (Retour ne les ferme pas encore).

### 4.2 Page 404 — `workers/member/src/worker.js`, `public/404.html`
Une adresse inconnue renvoie maintenant une page « Page introuvable » (statut 404, non indexée) avec des liens utiles. Testé seulement par lecture du code et affichage de la page ; le comportement du serveur se vérifie après déploiement.

### 4.3 Pages d'entreprise
- `contact.html`, `tarifs.html`, `remboursement.html`, `en/index.html`, liens ajoutés dans tous les menus et pieds de page, redirections `/contact`, `/tarifs`, `/pricing`, `/faq`, `/aide`, `/remboursement`, `/en`…
- Contenu repris uniquement de ce que le site publie déjà. Ce qui manque est marqué **[À COMPLÉTER]** : numéro WhatsApp, adresse postale, durée des Pass, conditions d'annulation d'un Pass, délai et mode de remboursement.
- Contrôle : 13 pages × téléphone et ordinateur : 1 titre principal par page, aucun débordement, aucune erreur, 25 liens internes vérifiés, 0 mort.
- **Remboursement, CGU, Confidentialité et Mentions légales doivent être validés par un professionnel du droit.**

### 4.4 Stabilité visuelle de `/utilisateur/`
CLS 0,334 → 0 à partir de la deuxième visite (la place du bandeau est réservée). Première visite : toujours 0,334.

### 4.5 Boutique MS CHOP
- La bulle de l'assistant passe au-dessus de la barre d'achat sur une fiche produit : plus de chevauchement (mesuré dans l'aperçu).
- « Mes achats » visible dans le menu des visiteurs ; la connexion est demandée puis ramène aux achats.
- Liens Tarifs, Remboursement et Contact dans l'Assistance.
- 192 tests de la boutique réussis. Dans l'aperçu Lovable, les fonctions serveur de la boutique répondent en erreur faute de vos clés Firebase : paiement et commandes n'ont pas pu y être testés.

### 4.6 Vidéos (20 s, 1280 × 720, muettes, textes incrustés + fichier de sous-titres)
| Vidéo | Poids | Intégrée dans |
|---|---|---|
| Présentation | 1,44 Mo | accueil du site |
| MSDN Web Builder | 1,42 Mo | page `/builder/` |
| MS CHOP | 1,35 Mo | boutique, page « Comment ça marche » |

Elles ne se chargent qu'au clic (`preload="none"`), avec une image d'attente. Les anciennes vidéos ne sont pas supprimées. À vérifier par vous : la vidéo boutique dit « sans inscription » (vrai pour consulter ; l'achat sans compte est limité aux e-books).

### 4.7 Référencement
- Sitemap : 14 → 19 pages fixes (les articles d’actualité s’y ajoutent automatiquement), régénéré depuis `src/seo.js` ; robots.txt inchangé dans ses règles.
- Nouveau guide : `/conseils/creer-site-web-afrique/`, écrit à partir des fonctions réelles de Web Builder.
- Recherches mensuelles (source Semrush ; Niger et Côte d'Ivoire ne sont pas couverts par l'outil, la demande locale y est donc inconnue) :

| Mot-clé | Sénégal | Cameroun |
|---|---|---|
| formation en ligne | 480 | 480 |
| gagner de l'argent en ligne | 390 | 260 |
| mobile money | 210 | 720 |
| créer un site web | 30 | 110 |
| hébergement site web | 30 | 30 |
| créer un site internet gratuit | 20 | 20 |
| créer une boutique en ligne | 20 | 20 |
| vendre en ligne | 10 | 10 |
| créer une application sans coder / vendre des ebooks | inconnu | inconnu |

Lecture : la demande la plus forte porte sur la formation en ligne, les revenus en ligne et le Mobile Money, pas sur la création de sites. Les prochains guides utiles sont donc de ce côté.

### 4.8 Tests automatiques après modifications
Espace Membres : suite complète réussie (dont le nouveau test Retour). Centre Fondateur : réussie. Web Builder : 11 / 11. Boutique : 192 / 192. Compilation de la boutique : OK.

## 5. Proposition de slogan
Le slogan actuel « Vos compétences. Vos projets. Votre réseau. » est court, clair et sans faute : je propose de le garder partout. L'Espace Membres utilise une autre phrase (« Apprendre. Évoluer. Construire son avenir. ») : n'en garder qu'une des deux rendrait la marque plus cohérente.

## 6. Demandé mais non réalisé
- **Mise en ligne, préproduction puis production** : accès Cloudflare manquant.
- **Étape 5 (MS BUILD)** : comptes en un clic pour chaque application créée (inscription, connexion, vérification d'e-mail, mot de passe oublié, liste des inscrits, export CSV), plugin Supabase, plugins installables un par un, sous-domaine automatique sur un domaine séparé. Non commencé. C'est un chantier serveur sensible (mots de passe, isolation entre clients) que je ne veux pas livrer sans pouvoir le déployer et le tester sur votre compte.
- **Refonte complète de l'App Shop et identité visuelle unique sur toutes les pages** : non faite. La boutique a déjà catégories, recherche, tri, fiches, panier, paiement et « Mes achats » ; je n'ai corrigé que les défauts constatés. Les fiches n'ont qu'une image (pas de captures multiples).
- **Allègement de l'Espace Membres** (65 feuilles de style) et CLS de la première visite.
- **Version anglaise complète** : seule une page de synthèse existe.
- **Google Search Console et Bing Webmaster Tools** : la connexion demande votre accord dans une fenêtre, ce que vous m'avez demandé d'éviter. Un fichier de vérification Google est déjà présent sur le site.
- **Parcours complets** inscription, création d'application, installation de plugin, achat, déconnexion : non testés (ils créent des données réelles ou coûtent de l'argent). Testés : connexion, navigation, Retour.
- **Audit de sécurité** (règles Firebase, secrets, anti-robots) : seuls les tests existants du dépôt ont été relancés ; pas d'audit nouveau.
- **Second audit complet après mise en ligne** : impossible avant votre déploiement.

## 7. Ce qui reste à faire de votre côté
1. Déployer (README, 4 commandes), puis faire les 4 vérifications indiquées.
2. Remplacer les **[À COMPLÉTER]** : WhatsApp officiel, adresse postale, durée des Pass, annulation d'un Pass, délai et mode de remboursement.
3. Faire valider les textes juridiques par un professionnel.
4. Trancher : carte bancaire proposée ou non, et aligner la page Aide et `llms.txt`.
5. Remplir la boutique : 3 produits seulement, trois rayons vides.
6. Informations d'entreprise : le site indique « activité en cours de formalisation », NIF et RCCM non attribués. Les mettre à jour dès l'immatriculation.
7. Soumettre `https://msdigitalnetwork.site/sitemap.xml` dans Google Search Console et Bing Webmaster Tools.
8. Tester le bouton Retour sur un vrai téléphone Android et un iPhone après déploiement.
9. Refaire `agent-studio/public/icons/icon-512.png` (abîmé dans le ZIP reçu) et corriger le logo transparent.
10. Me dire si vous voulez que j'attaque l'étape 5 (comptes et plugins de MS BUILD) et l'allègement de l'Espace Membres.

## Mise en ligne du 27 décembre 2026 (01:43–01:50 UTC)

Déployé avec wrangler et le jeton Cloudflare fourni par le propriétaire. Les tests sont lancés dans l'arborescence d'origine (`msdn/shop/MS_DIGITAL_SHOP`, `msdn/security/msdn-project`), car plusieurs scripts lisent ces chemins.

| Application | Version avant (retour arrière) | Version en ligne | Tests avant envoi |
|---|---|---|---|
| Espace membre et site public (`msdn-membres`) | a2bbcc66-5802-4182-80ba-794deb120643 | 52b8bb87-d52d-48e0-ba81-7b5d64fecfbf | npm test : réussi |
| MS BUILD (`msdn-web-builder`) | 2edfeb87-e24b-495c-8b35-d1a703c42aa8 | 787b0fff-2835-4196-a0fa-15fb6b0b07b6 | 11/11 |
| Espace fondateur (`msdn-fondateur`) | e8e2d328-f9f0-45c4-ad7a-0350565ee22e | af5249a6-5fa2-41cb-95d8-bf249c3a1b1e | npm test : réussi |
| Boutique MS CHOP (`ms-chop`) | 665eaa47-cd22-45f9-9a04-5228f967fbbe | 889afb0e-17d9-4cdd-9c70-606df696c43e | version d'essai vérifiée avant bascule |

Retour arrière : `npx wrangler rollback <version avant>` dans le dossier de l'application.

Vérifié en ligne après envoi : `/contact`, `/tarifs`, `/remboursement`, `/faq` redirigent vers leur page ; `/en/` 200 ; page inconnue → 404 en HTML ; sitemap 20 adresses ; vidéo de présentation servie ; boutique sans erreur ni fichier manquant ; bouton Retour avec le compte de test : Formations → Portefeuille → Messages, Retour ×3 → Portefeuille, Formations, Accueil, Avancer → Formations, 0 rechargement.

Non appliqué : les tâches planifiées de l'espace fondateur décrites dans `wrangler.toml` (5 horaires). Cloudflare a refusé : limite de 5 tâches planifiées du compte gratuit. L'horaire déjà en place (`* * * * *`) est resté inchangé.

La boutique se construit dans `dist/` (et non `.output/`) : déployer avec `npx wrangler versions upload -c dist/server/wrangler.json --compatibility-flags nodejs_compat`, puis `npx wrangler versions deploy`.

## Complément du 27 décembre 2026 (02:00 UTC)

Variables : pour `msdn-membres` (33), `msdn-web-builder` (10), `msdn-fondateur` (47) et `ms-chop` (17), la liste des variables, secrets et liaisons est identique avant et après la mise en ligne (0 perdue, 0 ajoutée). `msdn-sites` : 5, inchangées.

MS BUILD : le code accepte maintenant une adresse `projet.<domaine>` (variable `SITES_HOST_SUFFIX`, non activée). Versions : `msdn-web-builder` 0e3756ca-7754-403a-a822-df225e244e41 (avant : 787b0fff-2835-4196-a0fa-15fb6b0b07b6), `msdn-sites` 38c1544f-4ad9-4381-962f-b48537a5bbb2 (avant : 0999cdb5-8b2b-457e-bb3d-4a6d474957e1). Tests 14/14. Il reste à créer l'enregistrement DNS générique et la route, puis à régler la variable (voir `workers/web-builder/README.md`).

## Mise à jour du 27/12/2026 (03 h) — écran MS BUILD et pages d’information

- MS BUILD : tableau de bord et écran d’un projet refaits pour le téléphone (menu en bas, adresse du site sur une ligne avec bouton Copier, « Voir le site », compteurs compacts). Testé à 360 px et 1280 px sur un aperçu local (aucun débordement, copie de l’adresse, navigation) puis en ligne avec le compte de test ; 14/14 tests.
- Pages Contact, Tarifs, Remboursement : mentions « [À COMPLÉTER] » retirées, aucune information inventée.

| Application | Version avant | Version après |
| --- | --- | --- |
| msdn-web-builder | 0e3756ca-7754-403a-a822-df225e244e41 | 5c9eefbc-d104-4d4e-a446-7587b503be70 |
| msdn-membres | 52b8bb87-d52d-48e0-ba81-7b5d64fecfbf | 946af695-064f-45bd-af67-677b6a68b24d |
| msdn-fondateur | af5249a6-5fa2-41cb-95d8-bf249c3a1b1e | dd4d22ec-623d-42db-960c-a780a7a9a2ad |

Liaisons et variables après envoi : web-builder 10, membres 33, fondateur 47 (inchangées). Retour arrière : `npx wrangler rollback <version avant>` dans le dossier de l’application.
