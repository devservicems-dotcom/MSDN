# Correctif d'accès réseau mobile — 23 décembre 2026

## Diagnostic établi depuis le projet et la configuration Cloudflare

- La zone `msdigitalnetwork.site` est active sur Cloudflare et les enregistrements A/CNAME de l'hôte public sont en mode proxy.
- Le Worker Membres possède une route `msdigitalnetwork.site/*`; des routes spécifiques existent pour `/shop*`, `/fondateur*`, `/growth*`, `/ia*`, `/mcp*` et la livraison.
- Les vérifications Cloudflare n'ont trouvé aucune règle d'accès IP ni de règleset WAF personnalisé attachés à la zone. Le contrôle Browser Integrity Check est toutefois activé.
- Le Worker Membres redirigeait toutes les pages publiques de `*.workers.dev` et `*.netlify.app` vers `https://msdigitalnetwork.site`. Un accès de secours par `workers.dev` était donc renvoyé vers le même domaine qui pose problème.
- La zone a IPv6 activé, le certificat SSL est actif et `TLS 1.3` est activé. `Always Use HTTPS` était désactivé ; je l’ai activé via le compte Cloudflare et relu la valeur `on` après modification.

## Modifications du code

La redirection forcée depuis `workers.dev` et `netlify.app` a été supprimée. Ces hôtes servent maintenant de voies de secours sans rediriger immédiatement vers le domaine personnalisé. Les balises canonical et le sitemap continuent de déclarer `https://msdigitalnetwork.site` comme domaine SEO principal. Les redirections `www` et HTTP vers le domaine HTTPS principal restent actives.

## Limite importante

Le symptôme « fonctionne en Wi-Fi ou VPN, mais pas en données mobiles » est compatible avec un problème DNS, IPv6/routage ou un filtrage appliqué par l'opérateur mobile. Les sources Cloudflare précisent qu'un FAI peut filtrer certaines adresses IP partagées Cloudflare et que Cloudflare ne peut pas rétablir à lui seul une connectivité bloquée au niveau du FAI. L'accès `workers.dev` est une solution de secours à essayer, pas une garantie si le réseau filtre largement Cloudflare.

Le compte Cloudflare ne donne pas ici d'élément prouvant quel opérateur ou quelle route réseau échoue. Il faut confirmer depuis une SIM concernée avec l'URL exacte et l'erreur affichée. Ne pas supprimer les A records ni désactiver le proxy Cloudflare : cela pourrait casser les routes Workers.

## Tests

- `node scripts/test-seo-2027.mjs` doit confirmer la disponibilité des hôtes de secours et le maintien du domaine canonique SEO.
- Le test mobile réel doit être effectué sans VPN, en données mobiles, dans un onglet privé, avec Wi-Fi désactivé.
- Si le domaine principal échoue mais le Worker de secours s'ouvre, fournir l'erreur et le nom de l'opérateur au support du FAI ; si les deux échouent, tester un second opérateur et vérifier les routes Cloudflare/FAI.

## Publication

Cette archive contient le correctif source. Le Worker Membres doit être redéployé pour activer le secours workers.dev. Le réglage Cloudflare `Always Use HTTPS` a, lui, déjà été activé en production. Aucun secret, variable, enregistrement DNS ni règle WAF/IP n’a été modifié.
