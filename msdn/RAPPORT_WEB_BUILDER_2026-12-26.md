# MSDN WEB BUILDER + réparations de l'écosystème — 26-12-2026

## Nouveau : MSDN WEB BUILDER (`security/msdn-project/web-builder`)
- Interface web (`/builder`) : connexion MSDN, projets, éditeur de fichiers, import ZIP et GitHub, déploiements,
  domaines, variables et secrets, notifications, connexion Claude, administration Founder.
- STARTER 50 Mo / VIP 70 Mo par application (mesurés côté serveur), visites mensuelles comptées côté serveur.
- Mise à jour intelligente : l'ancienne version reste en ligne tant que la nouvelle n'est pas validée.
- Serveur MCP `/builder/mcp` avec autorisation OAuth, isolation stricte par utilisateur.
- Application mobile iPhone/Android (projet Lovable, pas dans ce ZIP) connectée à la même API.

## Écosystème
- Page d'accueil Membres raccourcie, pays affichés horizontalement par zone, objectifs de MS Digital Network,
  présentation de Web Builder, avis des membres (publiés après relecture par l'équipe).
- Espace Founder : pages « Avis & commentaires » et « Web Builder », compteurs d'éléments à traiter.
- Notifications : préférences, événements de Web Builder relayés vers l'Espace Membres (push et e-mail configurés).
- Liste des pays/régions complète pour les formulaires (Membres et MS CHOP).
- SEO autorisé uniquement : sitemap, robots.txt, llms.txt, titres et descriptions. Aucun contenu caché ni
  différent pour les robots (pas de « cloaking »).
- Corrections de compilation/tests : assistant IA Membres, MSDN AI Growth, Agent Studio, MS CHOP, AI Manager.

## Tests exécutés (local)
- Web Builder : 11/11 (quotas 50/70 Mo, déploiement, échec, isolation, visites, secrets, MCP, OAuth, admin).
- Membres : 113/113 + tests géographie et notifications/avis. Founder : suite complète OK.
- MS CHOP : 192/192 + compilation. Agent Studio : 134 + compilation. MSDN AI Growth : 35 + compilation.
- Audit syntaxe : 567 fichiers JS, 507 TS, 41 JSON, 0 erreur (`node tools-build/audit-syntax-and-config.mjs`).

## Pas encore fait (dépend de ton compte Cloudflare)
1. Rien n'est déployé : aucun test n'a été fait sur les vrais Workers, D1 ou R2.
2. Créer D1 et R2 et renseigner `database_id` (voir `web-builder/README.md`).
3. Secrets : `SECRETS_KEY`, `MSDN_WORKER_INTERNAL_TOKEN` (même valeur sur Web Builder et Membres).
4. Domaines personnalisés : Cloudflare for SaaS (facultatif).
5. E-mails : ils partent seulement si l'envoi e-mail de l'Espace Membres est configuré.
6. L'indexation Google et sa rapidité ne peuvent pas être garanties : soumettre le sitemap dans Search Console.

## Limites
- Les sites hébergés sont statiques (HTML, CSS, JavaScript) : pas de PHP, Python ou Node côté serveur.
- Offres gratuites Cloudflare : 100 000 requêtes par jour pour tout le compte, D1 100 000 écritures par jour,
  R2 10 Go. Au-delà, une offre payante est nécessaire.
