# Correction « Trop de demandes » — vérification e-mail (10 décembre 2026)

## Cause trouvée dans le code
Le message « Trop de demandes ont été envoyées » est celui de Firebase (`auth/too-many-requests`), pas celui de MSDN.
À chaque **connexion** d'un compte non vérifié, l'application envoyait seule un e-mail : d'abord Gmail MSDN, puis, si Gmail échouait, Firebase **deux fois de suite** (URL officielle, puis lien par défaut). Quelques ouvertures de la page suffisaient à déclencher la limite Firebase, sans aucun clic de ta part. Côté serveur, un échec Gmail consommait aussi une des 3 tentatives autorisées toutes les 15 minutes.

## Corrections
- `member/public/utilisateur/app.js` : plus aucun envoi automatique à la connexion ; un seul appel Firebase si la limite ou le fournisseur est bloqué ; délai de 60 s sur « Renvoyer l'e-mail » ; messages d'erreur plus précis.
- `member/server/auth-email.js` + `_ratelimit.js` : une tentative est rendue si l'envoi échoue (nouvelle fonction `refundRateLimit`).
- `member/public/conseils/index.html` : fil d'Ariane Schema.org (BreadcrumbList) ajouté.
- Tests : `test-auth-email-fixes.mjs` complété ; `test-referral-rules-and-menu.mjs` aligné sur la commission VIP à 2 000 FCFA (règle documentée le 9 déc.).

## Résultats
89 scripts de test sur 93 réussis. Les 4 autres (`test-health-auth`, `test-komipay-browser-info`, `test-founder-totp-bridge`, `test-seo-2027`) n'ont pas pu démarrer ici : le paquet `firebase-admin` est absent de l'archive (pas de réseau). À lancer après `npm install`. Syntaxe de tous les .js/.mjs Membres et Fondateur : OK.

## SEO (mission du fichier txt)
L'état existant a été relu : robots.txt (aucune URL des sitemaps bloquée), sitemaps, canoniques, JSON-LD Organization/WebSite/WebPage/BreadcrumbList/FAQ, llms.txt, pages privées en noindex. Une seule lacune de données structurées a été comblée (Conseils). Les contrôles HTTP en production n'ont pas pu être refaits ici (pas de réseau).

## À faire de ton côté
1. Redéployer `msdn-membres` (`npx wrangler deploy`).
2. Si le message revient après plusieurs heures : vérifier que Gmail est bien connecté dans Fondateur → Paramètres (cause probable de l'échec du premier canal) et que `msdigitalnetwork.site` est dans Firebase → Authentication → Domaines autorisés.
3. Attendre 30 minutes avant de retester un compte déjà bloqué par Firebase, puis cliquer une seule fois sur « Renvoyer l'e-mail ».
4. Je n'ai pas pu reproduire le problème « toutes les pages / cofondateur ne fonctionnent pas » : aucun message d'erreur ni capture jointe. Envoie la page et le texte exact affiché pour que je le traite.

## Ajout (même jour) — e-mail de vérification muet sur Membres, Fondateur et Shop
Le lien de réinitialisation fonctionne parce qu'il n'utilise ni jeton de session ni limiteur. La vérification, elle, dépend du jeton de session, de la lecture du compte et du limiteur en base. Le code ne permet pas de désigner lequel échoue en production, car l'erreur réelle était masquée. Changements :
- Limiteur tolérant : s'il est indisponible, l'envoi n'est plus bloqué (`member/server/auth-email.js`).
- Vérification du jeton : second essai sans le contrôle « révoqué » en cas de panne technique (Membres et Fondateur).
- Les erreurs affichent maintenant « (code : … / étape) » dans Membres, Shop et Fondateur. Si l'e-mail ne part toujours pas après redéploiement des trois Workers, ce code indique la cause exacte.
- Redéployer `msdn-membres` (utilisé aussi par le Shop) et `msdn-fondateur`.

## V3 — « limite d'envoi atteinte »
Le lien de réinitialisation passe par Gmail et fonctionne : la limite n'est donc pas celle de Gmail. Elle vient de Firebase : quand le serveur MSDN échouait pour une raison quelconque, l'app basculait automatiquement sur Firebase, dont la limite d'envoi se remplissait puis masquait la vraie erreur. Désormais Firebase n'est utilisé que si la messagerie MSDN n'est pas configurée ; sinon le code d'erreur réel du serveur est affiché. Si Gmail atteint un jour son quota, un message dédié l'indique (`GMAIL_SEND_LIMIT_REACHED`).
Le blocage Firebase déjà en cours peut durer de 30 minutes à quelques heures : ne pas cliquer pendant ce temps, puis un seul clic.
