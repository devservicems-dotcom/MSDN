# Rapport — Notifications et e-mails automatiques multi-applications MSDN

**Date :** 26 décembre 2026  
**Base :** archive complémentaire MSDN fournie dans cette conversation.  
**Livraison :** intégration au code source ; aucun compte externe ni Worker de production n’a été modifié depuis cette session.

## 1. Fonctionnement central

Les événements métier sont envoyés vers le système central du Worker Membres. Celui-ci :

1. ajoute une notification dans l’espace du membre ou du personnel ;
2. tente le Web Push si le membre a déjà autorisé les notifications sur son appareil et si les clés VAPID sont configurées ;
3. place l’e-mail transactionnel dans `msdn/v3/notificationEmailQueue` ;
4. laisse le Cron du Worker Membres envoyer les e-mails, sans retarder l’action métier ;
5. vérifie le compte Firebase, l’adresse e-mail vérifiée, les préférences, les limites horaires et les tentatives avant l’envoi.

Le traitement de la file est planifié toutes les cinq minutes. Les liens internes sont limités par application. Les liens e-mail de MS AGENT STUDIO et MS AI MANAGER pointent vers leurs véritables Workers `workers.dev` ; leurs notifications push restent sur l’origine Membres, conformément aux contrôles d’origine du service worker.

## 2. Couverture des applications dont les sources sont présentes

| Application | Déclencheurs intégrés dans les sources |
|---|---|
| **MSDN Membres** | Événements de paiement confirmé, refusé ou expiré, dépôts, retraits, Pass, portefeuille, campagnes, marketplace, candidatures, décisions de tâches, demandes de partenariat, support, messages, avis/preuves, génération et résultats des outils IA, rappels et activités planifiées. |
| **MSDN Fondateur** | Nouvelles demandes à examiner, décisions sur les tâches et candidatures partenaires, comptes suspendus/réactivés, retraits, paiements, support, alertes administratives et événements de l’équipe. |
| **MSDN Delivery** | Demande d’inscription d’un livreur, affectation, acceptation/refus, prise en charge, changements de statut, fin de livraison, retards, litiges et réponses aux réclamations. |
| **MS CHOP** | Paiement confirmé pour l’acheteur, le vendeur et l’affilié ; événements de commande, expédition, suivi, réception, réclamation, notification de boutique/produit et certaines actions de compte. Les e-mails de livraison/commande déjà prévus restent complémentaires. |
| **MSDN AI Growth** | Résultats et échecs des actions de cours, modules, voix, publications, plans, tâches programmées, contenu, campagnes, médias, canaux et configuration Telegram. |
| **MS AI Manager** | Résultats et échecs des actions API POST, avec notifications dédiées pour autonomie/CEO, assistant, Telegram et transferts Drive. Les webhooks entrants ne déclenchent pas une notification générique. |
| **MS AGENT STUDIO** | Changement d’état terminal des missions : succès, échec, blocage ou annulation. Le message invite l’utilisateur à ouvrir la conversation/le journal pour consulter le résultat. |
| **Founder MCP** | Les opérations qui passent par les services Membres/Fondateur héritent des notifications de ces services ; ce connecteur n’est pas un espace de notification autonome. |

Les messages e-mail annoncent le résultat et donnent le lien vers l’application concernée ; ils ne joignent pas automatiquement les sorties volumineuses, fichiers ou contenus générés.

## 3. E-mails : règles de sécurité et de délivrabilité

- Le Worker envoie via Gmail API OAuth avec le scope `gmail.send`.
- Seul le compte Google officiel MSDN autorisé par le flux OAuth existant peut connecter le jeton d’envoi.
- Les e-mails sont envoyés uniquement à une adresse Firebase vérifiée et à un compte non désactivé.
- La préférence `transactionalEmail` / `emailNotifications` peut désactiver les e-mails transactionnels.
- Limite : 18 messages transactionnels par heure et par utilisateur ; les autres messages sont reportés à l’heure suivante.
- Les échecs sont réessayés avec délais progressifs ; la file marque l’envoi comme échoué après six tentatives.
- Les événements utilisent un identifiant pour limiter les doublons.
- Les annonces et promotions ne sont pas envoyées par e-mail en masse. Une campagne marketing doit avoir un consentement marketing séparé ; les promotions actuellement prévues restent en notification/push.

### Identité de l’expéditeur

Par défaut, Gmail envoie depuis le compte officiel connecté et le Reply-To renvoie vers `support@msdigitalnetwork.site`. Pour afficher `noreply@`, `officiel@` ou `support@msdigitalnetwork.site` dans le champ From, chaque alias doit d’abord être ajouté et vérifié dans Gmail « Envoyer des e-mails en tant que ». Ensuite seulement, le rôle correspondant peut être ajouté à `MAIL_SEND_AS` (`noreply,officiel,support`). Le code n’usurpe pas une adresse de domaine non vérifiée.

## 4. Réglages requis dans Cloudflare / Google

À contrôler dans le Worker **`msdn-membres`** (valeurs réelles à conserver dans Cloudflare Secrets, jamais dans le ZIP) :

- `FIREBASE_SERVICE_ACCOUNT_JSON`
- `FIREBASE_DATABASE_URL`
- `GOOGLE_OAUTH_CLIENT_ID`
- `GOOGLE_OAUTH_CLIENT_SECRET`
- `GMAIL_TOKEN_ENCRYPTION_KEY` (même clé que celle utilisée pour chiffrer le jeton Gmail existant)
- `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` pour Web Push
- `MSDN_WORKER_INTERNAL_TOKEN` pour la communication interne Agent Studio
- `MAIL_SEND_AS` seulement après vérification des alias Gmail correspondants

Le jeton Gmail est stocké chiffré sous `msdn/v3/private/mail/google`. La connexion Google doit être effectuée avec `msdigitalnetworkofficiel@gmail.com` au moyen du parcours OAuth MSDN ; le code exige un jeton de renouvellement et le scope `gmail.send`.

Bindings Cloudflare de service à vérifier :
- Growth → `MEMBER` vers `msdn-membres` ;
- AI Manager → `MEMBER` vers `msdn-membres` ;
- Agent Studio → `MEMBER` vers `msdn-membres` et le même `MSDN_WORKER_INTERNAL_TOKEN` configuré en secret ;
- Fondateur → `MEMBER` vers `msdn-membres`.

Le Cron du Worker Membres doit rester actif : `*/5 * * * *`. Il traite jusqu’à 50 e-mails par exécution.

## 5. Applications non raccordées dans cette archive

Le ZIP ne contient pas les sources complètes ni les points d’entrée Worker permettant d’ajouter les événements et le binding requis à **MS CODE AI**, **MS Manga API/Quiz**, **MS Video AI**, **Khadija AI** et **MSDN Growth System**. Certains sont cités dans les inventaires/rapports comme Workers existants, mais leurs sources applicatives ne sont pas fournies ici. Ils ne peuvent donc pas être déclarés raccordés à ce système. Il faudra leurs dépôts ou archives sources, puis une intégration sécurisée à la route d’événements.

## 6. Vérifications exécutées

- `node scripts/test-msdn-notification-email-queue.mjs` : **28/28 contrôles réussis**.
- Contrôle syntaxique des 40 fichiers JavaScript/TypeScript modifiés : réussi.
- `test-webpush.mjs` : signature VAPID, en-têtes et chiffrement vérifiés ; nettoyage des abonnements expirés réussi.
- `test-sharing-notifications.mjs` : partage, invitations, notifications Android et conservation des variables réussis.
- `test-push-readiness.mjs` et `test-push-diagnostics.mjs` (dossier Fondateur) : tests de configuration et de diagnostic réussis.

Les tests existants sont principalement des tests statiques/de logique. Le build complet de toutes les applications et leurs suites complètes n’ont pas été exécutés car leurs dépendances ne sont pas présentes dans l’archive de travail. Aucun e-mail réel n’a été envoyé pendant cette intervention ; les secrets et le jeton OAuth de production n’étaient pas accessibles. Aucun Worker Cloudflare n’a été redéployé.

## 7. Déploiement et test de bout en bout

1. Sauvegarder les variables et secrets existants, puis vérifier les secrets listés ci-dessus.
2. Vérifier que le flux Gmail OAuth est connecté et que le compte officiel est bien celui attendu.
3. Vérifier la permission de notifications dans le navigateur et les clés VAPID si le Web Push est souhaité.
4. Déployer les Workers modifiés depuis leurs dossiers de projet avec Node/Bun/Wrangler adaptés, sans écraser les secrets (`keep_vars`).
5. Effectuer un test sur un compte de test dont l’adresse est vérifiée : déclencher un événement non financier, vérifier la notification in-app, le push (si autorisé), puis l’e-mail reçu.
6. Tester un échec Gmail contrôlé, vérifier les reprises et l’état de la file ; ne pas générer des rafales de mails vers les vrais clients.
7. Tester chaque parcours métier réel (paiement, retrait, livraison, réclamation, résultat IA) dans son environnement de test avant activation générale.

**Conclusion :** les sources disponibles disposent désormais d’un dispositif commun de notifications in-app, Web Push et e-mails transactionnels pour les applications raccordées listées ci-dessus. La couverture n’est pas universelle pour les Workers dont les sources sont absentes et l’envoi réel restera inactif tant que Gmail OAuth, les secrets, les bindings et le Cron n’auront pas été vérifiés et déployés.
