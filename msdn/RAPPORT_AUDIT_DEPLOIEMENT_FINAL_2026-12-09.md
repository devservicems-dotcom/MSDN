# Audit et déploiement MSDN — 9 décembre 2026

Les cinq Workers de l’archive ont été redéployés avec Wrangler 4.172.1. Les variables et secrets de production ont été conservés avec `--keep-vars`. Chaque déploiement est actif à 100 %.

## Versions publiées

| Worker | Version active | État |
|---|---|---|
| Boutique `ms-chop` | `38a4d833-5ea5-4931-ad99-be65bf29fc5d` | Publié |
| Membres `msdn-membres` | `16d1afd9-61bb-4543-9560-ac4f3569df77` | Publié |
| Fondateur `msdn-fondateur` | `aa2fae2d-2524-4766-96c5-96537c310dfa` | Publié |
| Founder MCP `msdn-founder-mcp` | `1adaee6e-0076-43dc-8112-0202db95dad6` | Publié |
| Gestionnaire IA `msdn-ai-manager` | `47cec105-aa8f-4fc7-8bc8-e880db884923` | Publié |

## Tests et disponibilité

La Boutique a été construite avec succès. Ses 22 fichiers de test ont réussi, pour 118 tests au total. Membres et Fondateur ont réussi leur build et leur suite de tests. Les contrôles de syntaxe Node.js ont aussi réussi pour le Founder MCP et le Gestionnaire IA.

Les pages de la Boutique, Membres et Fondateur, les racines du Gestionnaire IA et du MCP, ainsi que la route `/health` du MCP ont toutes répondu HTTP 200 après publication. Les URL de production utilisées sont `https://msdigitalnetwork.site/`, `/utilisateur/`, `/fondateur/` et `/shop/`, ainsi que `https://msdn-ai-manager.msdigitalnetwork.workers.dev/` et `https://msdn-founder-mcp.msdigitalnetwork.workers.dev/health`.

Les tests fonctionnels locaux ne remplacent pas une validation authentifiée avec les comptes de production. Aucun paiement réel, e-mail, webhook, envoi Telegram ou opération de compte Firebase n’a été déclenché dans cet audit.

## Variables VAPID et notifications

Le code utilise la paire VAPID pour les notifications push dans Membres, Fondateur et Boutique. Cloudflare montre les liaisons VAPID sur Membres et Fondateur, mais pas sur la Boutique. La Boutique est publiée, mais ses notifications push resteront inactives tant que les variables suivantes n’y auront pas été configurées avec exactement les mêmes valeurs que la paire existante : `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` et `VAPID_SUBJECT`.

La clé privée actuelle n’est pas lisible via l’API Cloudflare et n’est pas présente dans l’archive. Elle n’a donc pas été recopiée. La paire privée ne doit pas être distribuée à tous les Workers : le Founder MCP et le Gestionnaire IA ne contiennent aucun usage VAPID. Le manifeste `VARIABLES_CLOUDFLARE.md` a été corrigé pour documenter la configuration requise de la Boutique et la frontière de sécurité de cette clé.

Pour activer les notifications de la Boutique, ajouter les valeurs depuis une source sécurisée dans les paramètres du Worker `ms-chop` dans Cloudflare : `VAPID_PUBLIC_KEY` et `VAPID_SUBJECT` comme variables, puis `VAPID_PRIVATE_KEY` comme secret. La valeur privée doit provenir de la même paire utilisée par Membres et Fondateur. Ne pas générer une nouvelle paire si les abonnements existants doivent rester valides.

## Résultats de sécurité

L’audit des dépendances de production de la Boutique avec `pnpm audit --prod` signale deux vulnérabilités : une de gravité élevée et une faible. La vulnérabilité élevée concerne une dépendance transitive `@grpc/grpc-js` dans la chaîne Firebase; une version corrigée est signalée par l’avis de sécurité. L’audit n’a pas modifié les dépendances afin d’éviter un changement non testé.

Les installations de Membres et Fondateur signalent chacune 29 vulnérabilités dans l’arbre complet de dépendances : 23 modérées, quatre élevées et deux critiques. Un contrôle limité aux dépendances de production (`npm audit --omit=dev`) signale 11 vulnérabilités pour chacun : dix modérées et une critique. L’avis critique concerne `websocket-driver` jusqu’à la version 0.8.2 et indique qu’un correctif est disponible via `npm audit fix`. Les versions n’ont pas été forcées pendant le déploiement; prévoir une mise à jour contrôlée et relancer les tests avant un nouveau déploiement.

Une recherche de motifs de clés a trouvé des clés d’API Firebase dans des fichiers de configuration frontend. Ce sont des identifiants client destinés à être exposés aux navigateurs, et non des clés privées Firebase. Vérifier cependant les restrictions d’API, les domaines autorisés et les règles Firebase pour éviter leur usage hors du site.

Aucun secret de production n’a été ajouté au ZIP. Les réglages secrets existants ont été conservés sur Cloudflare. Cet audit couvre les sources, les tests, les dépendances et des requêtes HTTP de disponibilité; il ne constitue pas un test d’intrusion complet.

## Contenu de l’archive

Le ZIP final contient les sources livrées, le script de déploiement et ce rapport. Il exclut les répertoires `node_modules`, les caches de build et les valeurs de secrets. Le manifeste des variables a été complété pour refléter les usages VAPID observés dans le code.


## Correctif de la page d’accueil publique — 9 décembre 2026

À la demande du propriétaire, le bouton « Supprimer » de la galerie de l’écran d’accueil membre a été corrigé : il enregistre maintenant immédiatement la nouvelle liste côté serveur, au lieu de dépendre d’un second enregistrement séparé. Un test de non-régression vérifie cette soumission immédiate et le stockage d’une liste vide.

Sur l’accueil public, « Se connecter » et « Créer un compte » ont été retirés du bloc de présentation. Le contrôle pause du carrousel a été supprimé. Les indicateurs de position restent disponibles. Les photos s’affichent sur toute la largeur de la carte, gardent leurs proportions et ne sont plus limitées en hauteur ni recadrées.

Les builds et suites complètes de tests Membres et Fondateur ont réussi. Le Worker Membres a été redéployé en version `77ca14cc-999e-40c5-92d0-c128378ea848`; le Worker Fondateur en version `c272f66c-4fe8-46ae-a9b1-bafdfceab331`. Les deux versions servent 100 % du trafic.

Les pages et assets publics vérifiés sur `workers.dev` répondent HTTP 200. Le JavaScript publié ne contient plus les contrôles pause, connexion ou création de compte dans le bloc public. Le CSS publié confirme l’affichage complet des photos. Le JavaScript du Fondateur publié contient la soumission immédiate du retrait. Les requêtes de contrôle vers le domaine personnalisé `msdigitalnetwork.site` renvoyaient HTTP 403 depuis l’environnement d’audit; ce contrôle s’est appuyé sur les URL `workers.dev`.


## Dernière correction — carrousel et en-tête Fondateur

Le carrousel avançait uniquement lorsque la préférence système n’indiquait pas « réduire les animations », et une interaction mettait temporairement le défilement en attente. Ces blocages ont été retirés. Les photos avancent maintenant automatiquement toutes les quatre secondes quand la page est visible, y compris sur les appareils Android ayant activé cette préférence. Les points restent utilisables pour passer manuellement d’une photo à l’autre.

L’en-tête mobile du Centre Fondateur masquait son fil d’Ariane et ne montrait que des icônes. Il affiche désormais le titre « Centre Fondateur », la rubrique ouverte et les libellés « Thème », « Actualiser » et « Compte ».

Les suites complètes de tests et les builds Membres/Fondateur ont réussi après ces modifications. Versions actives à 100 % : Membres `68475a3d-a842-4138-9647-82867c79b391`; Fondateur `30f3a3b1-a690-4b01-802b-c5300a1f2c3e`. Le contrôle des URL `workers.dev` a confirmé HTTP 200 et la présence des nouveaux codes et libellés publiés.
