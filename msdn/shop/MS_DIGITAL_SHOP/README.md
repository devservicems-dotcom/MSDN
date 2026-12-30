# MS Digital Network — code source (version du 27 décembre 2026)

Ce dépôt contient tout l'écosystème MS Digital Network. La racine est la boutique **MS CHOP** (« App Shop », TanStack Start, servie sous `/shop/`). Les autres applications sont des Workers Cloudflare dans `workers/`.

| Dossier | Application | Adresse en ligne |
|---|---|---|
| racine (`src/`, `public/`) | MS CHOP — boutique | `msdigitalnetwork.site/shop` |
| `workers/member` | Site public + Espace Membres | `msdigitalnetwork.site/` et `/utilisateur/` |
| `workers/web-builder` | MSDN Web Builder (« MS BUILD ») | `msdigitalnetwork.site/builder` |
| `workers/founder`, `workers/founder-mcp` | Centre Fondateur | `/fondateur/` |
| `workers/delivery`, `workers/growth-app`, `workers/msdn-ai-manager`, `workers/cloud-storage` | Livraison, Growth, AI Manager, stockage | voir chaque `wrangler.toml` |
| `agent-studio/` | MS Agent Studio | voir son `wrangler.toml` |
| `docs/rapports/` | Tous les rapports, dont `AUDIT-AVANT-APRES-2026-12-27.md` | — |

Aucun mot de passe ni clé n'est dans ce dépôt. Les secrets se règlent dans Cloudflare (`wrangler secret put …`) ; les noms attendus sont dans les fichiers `.env.example` et `docs/rapports/VARIABLES_CLOUDFLARE.md`.

## Installer et tester

Il faut Node.js 22 ou plus récent.

```bash
# Boutique MS CHOP (racine)
npm install            # ou : bun install
npm run dev            # aperçu local : http://localhost:8080/shop/
npm test               # 192 tests

# Un Worker, par exemple l'Espace Membres
cd workers/member
npm install
npm test               # voir la remarque ci-dessous
```

Remarque : les tests des Workers lisent quelques fichiers de la boutique avec l'ancienne arborescence de livraison (`msdn/shop/MS_DIGITAL_SHOP` et `msdn/security/msdn-project`). Pour les lancer, reconstruire d'abord cette arborescence : `bash scripts/build-delivery-zip.sh /tmp/msdn.zip`, décompresser, puis `npm install && npm test` dans `msdn/security/msdn-project/member`, `founder` ou `web-builder`.

## Mettre en ligne (compte Cloudflare du propriétaire)

Sauvegarde d'abord : gardez le ZIP précédent, et notez la version active de chaque Worker (`npx wrangler deployments list`). Pour revenir en arrière : `npx wrangler rollback`.

```bash
npx wrangler login

# 1. Site public + Espace Membres (bouton Retour, pages Contact/Tarifs/Remboursement/404/EN, sitemap)
cd workers/member && npm install && npm test && npx wrangler deploy

# 2. MSDN Web Builder (vidéo de présentation)
cd ../web-builder && npm install && npm test && npm run deploy

# 3. Centre Fondateur (mêmes pages d'information)
cd ../founder && npm install && npx wrangler deploy

# 4. Boutique MS CHOP (bouton d'achat dégagé, « Mes achats » pour les visiteurs, nouvelle vidéo)
cd ../.. && npm install && npm run build && npx wrangler versions upload -c dist/server/wrangler.json --compatibility-flags nodejs_compat  # puis : npx wrangler versions deploy -c dist/server/wrangler.json
```

Après la mise en ligne, vérifier :

- `https://msdigitalnetwork.site/une-page-qui-n-existe-pas` affiche une page « Page introuvable » (et ne télécharge plus un fichier vide) ;
- `/contact`, `/tarifs`, `/remboursement`, `/faq`, `/en` redirigent vers les bonnes pages ;
- dans l'Espace Membres : Formations → Portefeuille → Messages, puis Retour trois fois revient à Portefeuille, Formations, Accueil ;
- `https://msdigitalnetwork.site/sitemap.xml` contient `/tarifs.html`, `/contact.html`, `/remboursement.html`, `/en/` et le nouveau guide.

## Modifier les pages d'information

Contact, Tarifs, Remboursement, 404 et la page anglaise sont générées par `workers/member/tools/build-info-pages.py`. Remplacer les mentions `[À COMPLÉTER]` dans ce fichier, puis lancer `python3 tools/build-info-pages.py` depuis `workers/member`, et recopier `contact.html`, `tarifs.html`, `remboursement.html` et `404.html` dans `workers/founder/public/`.
