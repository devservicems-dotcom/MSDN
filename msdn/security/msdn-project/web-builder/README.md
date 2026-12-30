# MSDN WEB BUILDER

Plateforme de création, de déploiement et d'hébergement de sites web et d'applications de MS Digital Network.

## Architecture

| Élément | Rôle |
|---|---|
| Worker `msdn-web-builder` | Interface, API, serveur MCP, OAuth — `msdigitalnetwork.site/builder` |
| Worker `msdn-sites` | Sert les sites publiés sur une **autre origine** (un site ne peut jamais lire une session MSDN) |
| D1 `msdn-web-builder` | Projets, fichiers, déploiements, journaux, quotas, notifications, jetons |
| R2 `msdn-web-builder` | Contenu des fichiers (rangés par empreinte SHA-256) |
| Liaison `MEMBER` | Notifications dans l'Espace Membres, push et e-mail |

Un déploiement prépare un *manifeste* de la nouvelle version, vérifie que tout est stocké, puis bascule en
une seule transaction. En cas d'échec, l'ancienne version reste en ligne ; après succès, les contenus devenus
inutiles sont supprimés.

## Mise en ligne (une fois)

Depuis ce dossier, avec `npx wrangler login` déjà fait :

```bash
npm install
npx wrangler d1 create msdn-web-builder        # copier database_id dans wrangler.toml ET wrangler.sites.toml
npx wrangler r2 bucket create msdn-web-builder
npm run migrate
npx wrangler secret put SECRETS_KEY            # 32 caractères aléatoires minimum (coffre des secrets)
npx wrangler secret put MSDN_WORKER_INTERNAL_TOKEN   # même valeur que sur msdn-membres
npm run deploy                                  # déploie la plateforme et l'hébergement
```

Sur `msdn-membres`, ajouter le même secret `MSDN_WORKER_INTERNAL_TOKEN` (32 caractères minimum) puis redéployer.

Vérification : `https://msdigitalnetwork.site/builder/api/health` doit répondre `{"ok":true,...}`.

Si le compte a déjà un sous-domaine `workers.dev` différent, adapter `SITES_BASE_URL` dans les deux fichiers.

## Sous-domaine automatique par projet (facultatif)

Par défaut un site publié est servi à `SITES_BASE_URL/<projet>/`. Pour obtenir `https://<projet>.<suffixe>/` :

1. DNS de la zone du suffixe : un enregistrement générique `*` (AAAA `100::`, proxy activé).
2. Route du Worker `msdn-sites` : `*.<suffixe>/*`. Les noms réservés (www, storage, sites…) ne peuvent pas être pris par un projet.
3. Variable `SITES_HOST_SUFFIX = "<suffixe>"` sur `msdn-web-builder` **et** `msdn-sites`, puis redéployer.

Un domaine séparé du site principal est préférable : un site d'utilisateur placé sous `msdigitalnetwork.site` peut écrire des cookies visibles par tout le domaine. L'adresse historique continue de fonctionner.

## Domaines personnalisés (facultatif)

1. Activer **Cloudflare for SaaS** sur la zone (100 noms d'hôte inclus sur l'offre gratuite).
2. Créer le DNS `sites.msdigitalnetwork.site` (proxy activé) et le définir comme « fallback origin ».
3. Sur `msdn-web-builder` : secrets `CF_API_TOKEN` (droit *SSL and Certificates: Edit*) et `CF_ZONE_ID`.
4. Dans `wrangler.sites.toml`, ajouter la route `{ pattern = "*/*", zone_name = "msdigitalnetwork.site" }`.
   Les routes plus précises (Membres, boutique, Builder) restent prioritaires.

Les domaines nus (`monsite.com`) ne sont pas pris en charge sur les offres gratuites : utiliser `www.monsite.com`.

## Réglages par défaut (modifiables dans Administration)

STARTER 50 Mo, VIP 70 Mo par application ; visites : 5 000 / 20 000 par mois ; projets : 3 / 10 ;
30 déploiements par 24 h ; 400 fichiers par projet ; les comptes sans Pass utilisent STARTER
(option « Pass obligatoire » disponible).

## Connecter Claude

Claude → Paramètres → Connecteurs → Ajouter un connecteur personnalisé → `https://msdigitalnetwork.site/builder/mcp`
(autorisation OAuth avec le compte MSDN). Claude Code :

```bash
claude mcp add --transport http msdn https://msdigitalnetwork.site/builder/mcp --header "Authorization: Bearer msdnwb_..."
```

## Limites connues

- Hébergement de sites et d'applications web côté navigateur ; PHP, Python ou Node côté serveur ne sont pas exécutés.
- L'import GitHub se fait par le bouton « Synchroniser » (pas de déploiement automatique à chaque push).
- Offre gratuite Workers : 100 000 requêtes par jour pour tout le compte ; D1 : 100 000 lignes écrites par jour.
- Les secrets sont chiffrés et stockés, mais un site statique ne les reçoit jamais.

## Tests

`npm test` — simulation locale complète (D1, R2, comptes et notifications simulés).
`node test/dev-preview.mjs 8799` — aperçu local avec données de démonstration.
