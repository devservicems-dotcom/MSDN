> **Avis de version :** ce rapport maître contient des consignes historiques de déploiement qui peuvent citer un script global absent de l'archive actuelle. Pour les commandes à utiliser, suivre exclusivement `INSTRUCTIONS_DEPLOIEMENT_WRANGLER.md`. Le rapport actuel de fusion est `RAPPORT-FUSION-REPARATIONS-MSDN-2026-12-23.md`.

# MS DIGITAL NETWORK — Rapport maître de préparation au déploiement

**Date de préparation : 22 décembre 2026**  
**Base :** `MSDN-FINAL-COMPLET-PDF-2026-12-22.zip` et le dossier stratégique PDF fourni (7 pages).

## Résumé honnête

Cette archive réunit les sources MSDN et corrige le parcours de déploiement coordonné. Les contrôles statiques ciblés et les tests de certaines fonctions passent. Le déploiement de cette nouvelle archive sur Cloudflare n'a pas été réalisé depuis cette session et les tests/builds complets ne sont pas certifiés. Il ne faut donc pas présenter cette version comme déjà validée en production.

## Corrections apportées dans cette passe

1. **Déploiement coordonné réparé :** script principal replacé à la racine, chemins recalculés depuis cette racine, utilisation de Bun pour les projets `bun.lock` et de npm pour Membres/Fondateur, chemin Growth corrigé (`security/msdn-project/growth-app/MSDN_AI_GROWTH`), Agent Studio ajouté, et vérification/création des buckets R2 utilisés.
2. **Secret inter-Workers :** `MSDN_WORKER_INTERNAL_TOKEN` est généré une fois puis conservé dans `~/.config/msdn/msdn-worker-internal-token` avec permissions locales strictes ; il est configuré identiquement sur Growth et Fondateur pour éviter une rotation involontaire à chaque relance.
3. **PWA :** chemin de base du test statique corrigé pour l'arborescence réelle de cette archive. Les cinq contrôles PWA ciblés passent.
4. **Règles Firebase source :** les copies Membres, Fondateur, Shop et le fragment Shop sont maintenant identiques dans le projet. Les permissions Shop conservent la première boutique gratuite, réservent les boutiques supplémentaires au VIP ou à un droit payé et lient les écritures produit/fichier au propriétaire non suspendu. Le test unifié comprend maintenant ces assertions.
5. **Documentation :** les anciennes instructions de déploiement ont été remplacées par un guide qui décrit les chemins, les commandes, les vérifications post-déploiement et les limites connues. Le PDF source est inclus dans `docs/`.

## Fonctions de l'écosystème déjà présentes ou améliorées dans la source

- **MS CHOP :** première boutique gratuite, deuxième boutique à 2 000 FCFA selon validation du paiement/droit ; marketplace multi-boutiques ; affiliation produit et coupons déjà présents dans le projet ; liens courts boutique/produit et QR téléchargeables ; commande WhatsApp ; pixels Meta/TikTok bloqués jusqu'au consentement ; rappel unique de panier après inactivité avec accord explicite.
- **Paiements :** récupération de commande après interruption réseau ; vérification côté serveur avant activation ; MyNITA et AmanaTa proposés pour les numéros nigériens lorsque KomiPay les active ; les autres méthodes dépendent de la configuration réelle des prestataires.
- **Membres / Fondateur / Delivery / Growth / AI Manager / Agent Studio :** sources et configurations Workers incluses, avec plusieurs contrôles statiques ciblés.
- **MS Live :** présentation « Bientôt disponible » uniquement. Aucun streaming monétisé ne doit être annoncé comme disponible.
- **Règles Firebase :** copies source synchronisées dans l'archive ; le script de déploiement ne publie pas les règles à Firebase automatiquement.

## Résultats de vérifications exécutées dans cette session

**Réussis :**
- Syntaxe Bash du script de déploiement et du wrapper Shop (`bash -n`).
- `test-pwa-static.mjs` : Shop, Membres, Fondateur, AI Manager, Growth.
- `test-unified-firebase-rules.mjs` : copies identiques, racine fermée, contrôles de propriété et de boutique.
- Smoke tests Founder MCP.
- Tests statiques du schéma et de l'interface AI Manager.
- Test de routage Delivery.
- Test Membres des liens courts et des rappels de panier.
- Tests ciblés Membres de corrections UI et de suivi de paiement.
- Tests statiques Shop QR publishing et final PDF features.
- Vérification JSON indépendante de l'égalité des règles Shop/Membres/Fondateur/fragment.

**Échec de la suite complète :** `npm test` dans Membres s'arrête au premier test nécessitant `firebase-admin/app`, absent du `node_modules` partiel de l'environnement. La connexion au registre npm n'a pas permis de restaurer proprement toutes les dépendances lors des tentatives précédentes. Bun n'est pas installé dans l'environnement de cette session ; aucun build Vite complet des projets Bun n'a donc pu être certifié. La version locale Node présente était `22.16.0`, alors que le déploiement est documenté avec Node `24.12+`.

## Éléments du PDF qui restent à développer, recevoir ou valider

| Demande du PDF | État actuel / action nécessaire |
|---|---|
| Filigrane nominatif sur chaque PDF acheté (`Nom`, `Email`, `Commande #ID`) | Non livré pour les PDF vendeur arbitraires. Nécessite un moteur PDF robuste, un test sur fichiers variés et un flux de téléchargement sécurisé. |
| Billetterie / réservation avec QR unique | Non livrée comme produit événementiel. Le ticket de support existant n'est pas une billetterie. Il faut créer émission, statut, scan, vérification serveur et anti-réutilisation. |
| MS Live : jetons, cadeaux, lives privés/payants, co-animation, classement et récompenses | Pré-lancement seulement. À conserver « Bientôt disponible » jusqu'au choix et à la validation de l'infrastructure vidéo, du système de modération, du portefeuille et des paiements. |
| Tableau de retraits 54 pays, opérateurs, seuils et délais | La table publique décrit les règles actuellement configurées. L'Espace Membres applique encore un minimum de 3 000 FCFA et 10 % de frais, avec contrôle Authenticator ; MS CHOP indique un minimum de 2 000 FCFA pour vendeurs/affiliés. Les valeurs proposées dans le PDF (Niger 1 000 FCFA / 24 h, UEMOA 2 000 FCFA / 24–48 h) ne sont pas garanties par les règles serveur et les contrats opérateurs ne sont pas vérifiés. Ne pas remplacer les règles actuelles par une promesse non prouvée.
| 3 à 5 témoignages réels et captures anonymisées de paiements | Non ajoutés : il faut recevoir des témoignages et des reçus réels, avec consentement et anonymisation. Aucun faux avis/preuve n'est inventé. |
| Recrutement 20 vendeurs/créateurs et campagne en 4 semaines | Action commerciale réelle, non automatisable depuis le dépôt de code. |
| Tests de paiement, retrait, livraison et e-mails en production | À effectuer avec comptes marchands actifs et petites transactions vérifiables. |

## Tarifs et textes publics

La page publique de Membres présente les prix de base Starter **2 300 FCFA** et VIP **5 750 FCFA** ; les prix peuvent refléter une promotion configurée. Le renouvellement Partenaire est indiqué dans le code et la FAQ à **4 000 FCFA pour 30 jours**. Les prix visibles sur la capture fournie (promotion en cours) doivent être vérifiés dans l'espace Fondateur avant chaque publication, car les promotions ont une date de fin.

La FAQ Shop indique déjà : première boutique gratuite, deuxième à 2 000 FCFA. Les liens directionnels publics doivent rester cachés et accessibles uniquement depuis les espaces privés appropriés.

## Cloudflare : état du déploiement

Une inspection en lecture seule du compte Cloudflare a confirmé que plusieurs Workers MSDN existent déjà et ont des routes `workers.dev`/domaine personnalisé et des bindings. Elle ne prouve pas que la présente archive a été déployée. Les versions visibles au moment de l'inspection étaient antérieures à cette préparation locale. Le connecteur Cloudflare de la session a permis l'inspection des ressources mais pas l'envoi des fichiers locaux extraits comme un déploiement complet.

Le compte contient également un Worker distant nommé `msdn-growth-system`, mais cette archive ne contient pas de dossier source ni de configuration Wrangler correspondante. Le script n'y touche pas : il faut retrouver son dépôt/source d'origine avant de pouvoir le synchroniser ou le mettre à jour sans risque.

Le terminal de cette session ne disposait pas de Bun ni d'un Node 24.12+ compatible et n'avait pas de session Wrangler locale exploitable pour publier ces sources. **Aucun Worker n'a été remplacé ni déployé dans cette passe.**

## Déploiement par le propriétaire du compte

1. Extraire le ZIP.
2. Utiliser Node.js 24.12+, npm, Bun et Wrangler authentifié sur le compte MSDN.
3. Depuis le dossier racine `msdn/`, exécuter :

```bash
chmod +x DEPLOIEMENT_WRANGLER.sh
./DEPLOIEMENT_WRANGLER.sh
```

4. Le script s'arrête à la première erreur, conserve les variables Cloudflare existantes (`--keep-vars`), installe à partir des fichiers lock, lance les tests/builds configurés, applique les migrations D1 déclarées et déploie les Workers inclus. Il ne supprime ni bases, ni buckets, ni secrets.
5. Comparer les règles Firebase de l'archive avec celles de la console de production et les publier manuellement seulement après revue et sauvegarde.
6. Effectuer les essais mobiles et transactions réelles listés dans `DEPLOIEMENT_FINAL_MSDN.md`.

**Ne pas interpréter un déploiement Wrangler réussi comme une certification de paiement, retrait, conformité, sauvegarde ou sécurité.**
