# MS DIGITAL NETWORK — Livraison technique finale préparée

Date de préparation : 22 décembre 2026

Cette archive regroupe les sources des Workers et les corrections de cette passe. Elle ne constitue pas une certification de production : les environnements Cloudflare, Firebase, Cloudinary, Agora, KomiPay et MoneyFusion doivent encore être testés avec les comptes et secrets réels du propriétaire.

## 1. Fonctions intégrées dans cette passe

### Filigrane nominatif des e-books PDF
- Les nouveaux fichiers PDF sont envoyés à Cloudinary comme ressources `image` avec livraison `authenticated` afin de permettre les transformations PDF.
- Le téléchargement après achat passe par un service serveur signé qui superpose, sur les pages PDF, le nom de l'acheteur, son e-mail et la référence de commande.
- Les PDF historiques importés en `raw` ou sans métadonnées de protection sont bloqués avec un message demandant au vendeur de les réimporter. Ils ne sont jamais délivrés silencieusement sans filigrane.
- Pré-requis : `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` et autorisation de livraison/transformation PDF activée sur le compte Cloudinary.

### Billetterie QR à usage unique
- La billetterie peut être activée pour les produits de type formation, avec date et lieu.
- Les billets ne sont créés qu'après confirmation de paiement serveur.
- Un billet est émis par place achetée (quantité limitée à 100 par ligne de commande).
- Le QR contient un jeton signé ; seule son empreinte est conservée dans la base.
- Le contrôle d'entrée vérifie le vendeur propriétaire de l'événement ou l'administrateur et marque le billet `used` dans une transaction atomique Firebase. Un second scan du même billet est refusé.
- Le client consulte ses billets dans « Mes billets électroniques ».

### MS Live
- Le chemin technique Agora, l'obtention des jetons côté serveur, le chat, la présence, les invités/co-animateurs et les cadeaux avec débit/crédit côté serveur existent dans les sources.
- Le démarrage d'un direct intégré utilise maintenant l'état `preparing` : le direct n'est visible qu'après obtention réussie du jeton Agora ; en cas d'échec, il passe à `setup_failed`.
- Le formulaire de diffusion intégrée est désactivé dans l'interface publique et MS Live reste annoncé « Bientôt disponible » jusqu'à configuration et recette.
- Pré-requis : secrets Workers `AGORA_APP_ID`, `AGORA_APP_CERTIFICATE`, `FIREBASE_SERVICE_ACCOUNT_JSON`, `FIREBASE_DATABASE_URL`, dépendance `agora-token`, tests réels de vidéo, chat, invitations, cadeaux, modération et paiements. Aucun identifiant secret n'est inclus dans cette archive.
- Les cadeaux consomment le solde MSDN existant ; ce code ne certifie pas un rechargement ou un retrait réel de ces gains.

### Retraits et pays
- L'interface et le serveur reconnaissent une liste cohérente de 54 codes pays africains.
- Les opérateurs sont proposés uniquement si le Centre Fondateur les a activés explicitement pour le pays demandé. Les anciennes méthodes sans liste de pays restent limitées au Niger.
- Seuils alignés sur le PDF : Niger `1 000 FCFA`; pays UEMOA du dossier (`BJ`, `BF`, `CI`, `ML`, `SN`, `TG`, `GW`) `2 000 FCFA`; autres pays `3 000 FCFA` par prudence, car le PDF ne fixe pas de seuil pour cette zone.
- Les frais de retrait actuels de `10 %` sont conservés et affichés séparément ; ce pourcentage n'est pas défini par le PDF.
- Les délais du PDF sont présentés comme indicatifs et non garantis : Niger cible moins de 24 h, UEMOA 24–48 h, autres pays selon fournisseur et contrôle 2FA.
- Cette configuration ne veut pas dire que 54 réseaux de paiement sont raccordés : chaque pays/moyen doit être fourni, activé et testé. Les demandes de retrait demeurent traitées par l'équipe selon le circuit manuel actuel, sauf intégration fournisseur distincte.

## 2. Refonte visuelle

Le système visuel déjà intégré dans les sources est conservé et harmonisé :
- Membres : espace utilisateur, portefeuille, retraits, navigation et page MS Live.
- Fondateur : tableau de bord, opérations, gestion des moyens de retrait et modération Live.
- MS CHOP : catalogue, boutique vendeur, commandes, panier, portefeuille, portail livreur et contrôle des billets.
- Agent Studio : pages de l'application dédiée.
- AI Manager et Growth : tableaux de bord et vues internes.
- Delivery : interface livreur servie par MS CHOP et Worker de routage/API dédié.

Les Workers techniques sans interface utilisateur (`msdn-founder-mcp`, tâches cron et services API) n'ont pas de pages internes à redessiner.

## 3. Contrôles exécutés

Contrôles ciblés exécutés avec succès :
- Réseau/retraits UI.
- Page portefeuille/retraits.
- Méthodes de retrait et fallback pays.
- Couverture cohérente des 54 pays et seuils associés.
- Liens courts et relances panier avec consentement.
- Synchronisation des règles Firebase partagées.
- Pré-vérification MS Live et règles Firebase.
- Filigrane et billetterie QR (contrôles statiques du chemin de livraison et de validation).
- `node --check` sur les scripts JavaScript/serveur modifiés.
- Transpilation syntaxique TypeScript/TSX : 475 fichiers, aucune erreur de syntaxe.
- Validation JSON : 37 fichiers, aucune erreur.
- Vérification syntaxique `bash -n` du script Wrangler.

Limites de validation : l'environnement de travail ne possède pas `node_modules`, Bun, ni Node.js 24.12+ (il est en Node.js 22.16.0). Les builds complets React/Worker et le test complet de toutes les dépendances n'ont donc pas été certifiés dans cette session.

## 4. Éléments qui exigent des comptes réels avant certification

1. Cloudinary : réimporter les anciens PDF, confirmer que la livraison PDF authentifiée et la transformation multi-pages sont autorisées sur le compte, puis télécharger un vrai achat de test.
2. Firebase : publier les règles seulement après comparaison avec les règles de production, tester émission et réutilisation de billets avec deux comptes distincts.
3. Agora : ajouter les secrets côté Worker Membres, valider le direct depuis deux appareils et tester caméra, micro, invité, chat et fermeture du direct.
4. Paiements : tester KomiPay, MyNITA, AmanaTa et MoneyFusion avec les comptes et moyens officiellement activés. Aucun paiement réel n'a été exécuté par cette session.
5. Retraits : ajouter les moyens autorisés pays par pays dans le Centre Fondateur, puis effectuer une petite opération réelle confirmée pour chaque corridor. Aucun réseau sur les 54 pays n'est certifié par la seule présence de son code ISO.
6. Déploiement : l'archive n'a pas été publiée sur Cloudflare depuis cette session. Le script fourni déploie les Workers après installation des outils et réussite des tests ; il ne publie pas automatiquement les règles Firebase.

## 5. Secrets et données

Aucun fichier `.env`, clé privée PEM ou compte de service Firebase n'est inclus dans l'archive. Les variables existantes doivent être conservées dans les Workers Cloudflare. Ne jamais partager les secrets dans le ZIP ou le dépôt Git.
