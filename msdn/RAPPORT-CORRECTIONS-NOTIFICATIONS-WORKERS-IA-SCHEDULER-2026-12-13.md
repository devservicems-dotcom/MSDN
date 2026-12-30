# Rapport — corrections notifications, programmation IA et Delivery MSDN

Date : 13 décembre 2026

## Corrections intégrées

- Retrait du badge de « Notifications & annonces » : les messages personnels restent comptés uniquement dans « Messagerie & notifications ».
- Les compteurs personnels sont alignés sur les filtres de la liste visible (type, éléments masqués/supprimés et état lu). Une erreur de rafraîchissement efface les anciens badges plutôt que de conserver un nombre périmé.
- Le profil livreur du Fondateur principal demeure visible en lecture seule mais n’est pas compté comme une demande pouvant être approuvée. L’interdiction serveur d’auto-validation est conservée.
- Le lien « MSDN DELIVERY · Espace livreur partenaire » reste disponible dans MS CHOP et ouvre `/livreur/`, pris en charge par le Worker `msdn-delivery`. Les deux entrées externes du menu (Delivery et Espace Membres) occupent maintenant toute la largeur sur une ligne dédiée pour éviter leur chevauchement sur mobile. Les API Delivery sont relayées vers Membres et Shop vers le portail hébergé.
- Le formulaire de programmation possède désormais son propre choix d’application, son URL interne facultative, son titre, son message et son sujet IA. Il n’utilise plus le formulaire d’envoi immédiat.
- L’appel IA dispose d’un délai adapté, d’un modèle de repli pour les erreurs de modèle et d’une gestion de réponse qui accepte aussi un JSON entouré de texte.
- Les erreurs d’état Push et de chargement du planificateur sont affichées avec une action Réessayer, au lieu de laisser un indicateur de chargement permanent. Les boutons d’envoi et de programmation sont désactivés au départ puis activés selon l’état réel de l’application sélectionnée, et non selon un seul booléen global. Le résumé de la page n’annonce plus un état « prêt » global avant la vérification individuelle.
- L’index Firebase Realtime Database `status` / `runAt` est ajouté aux règles Founder et Membres pour l’exécution Cron des notifications planifiées.
- Le bouton « notification test » cible uniquement les appareils abonnés du compte Fondateur connecté ; le Worker refuse côté serveur un test visant un autre UID.
- Le planificateur reste déclenché par le Cron Fondateur `*/5 * * * *`; il écrit uniquement dans les branches de l’application sélectionnée. Le contrôle s’effectue toutes les cinq minutes : l’envoi peut donc partir avec un décalage de quelques minutes après l’heure choisie.
- Les routes HTTP du Worker Fondateur restent déclarées à la racine du TOML ; les URL des services sont uniquement dans `[vars]`. Le Worker Delivery est testé avant son déploiement par le script Wrangler.
- La page Notifications & annonces a une feuille de style v123 responsive et compatible thème sombre, avec des cartes, formulaires et états vides plus clairs.

## Vérifications locales

28 scripts de test ciblés réussis : Fondateur (badges, messagerie, Web Push, planificateur), Membres (livraison, sécurité, portée des notifications, règles Firebase, paiements), Shop (partage produit, retraits, affiliation, Claude MCP et flux de réparation), Delivery (proxy portail/API/push), AI Manager (UI et schéma D1), Founder MCP (smoke), Growth (préfixe de routes) et PWA/catalogue.

Contrôles statiques : 484 fichiers JavaScript/MJS/CJS vérifiés avec `node --check`, 309 fichiers TypeScript/TSX analysés sans erreur de syntaxe, 32 JSON et 9 configurations TOML parsés avec succès. Le bouton Delivery est testé avec un Worker simulé, pas sur le domaine public. La validation syntaxique ne certifie pas les connexions réelles Firebase, Gemini/Groq, VAPID, les abonnements Push ou les Workers déployés. Aucun build applicatif complet n’a été lancé, car les dépendances ne sont pas présentes dans cet environnement.

## Déploiement requis

1. Déployer les règles Realtime Database dans chaque projet Firebase concerné : depuis `security/msdn-project/member`, exécuter `firebase deploy --only database --config firebase.json --project ID_FIREBASE_MEMBRES` ; depuis `security/msdn-project/founder`, exécuter la même commande avec `ID_FIREBASE_FONDATEUR`. Remplacer ces deux valeurs par les vrais IDs de projet.
2. Déployer les Workers Membres, Shop, Fondateur et Delivery avec `DEPLOIEMENT_WRANGLER.sh` depuis le bon compte Cloudflare.
3. Vérifier `GEMINI_API_KEY` ou `GROQ_API_KEY` (ou `XAI_API_KEY`) dans les secrets du Worker Fondateur.
4. Vérifier que les trois Workers Push utilisent exactement la même paire VAPID et le même `VAPID_SUBJECT`.
5. Tester une programmation dans chaque application avec une date future proche, vérifier l’envoi Cron puis l’ouverture du lien depuis la notification.

Aucun déploiement, notification push réelle ni envoi commercial n’a été effectué depuis cet environnement. Le build complet dépend de l’installation des dépendances du projet.
