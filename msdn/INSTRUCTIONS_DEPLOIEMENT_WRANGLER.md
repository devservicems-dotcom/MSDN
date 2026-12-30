# Déploiement MSDN — guide de référence

Cette archive **ne contient pas de script global `DEPLOIEMENT_WRANGLER.sh`**. Déploie chaque Worker depuis son propre dossier, après avoir vérifié le nom du compte Cloudflare, les bindings et les secrets déjà configurés. Pour appliquer les réparations du 23 décembre 2026, seuls **MSDN AI Growth** et **MSDN Membres** doivent être redéployés.

## Conditions nécessaires

- Node.js 22 ou ultérieur et npm pour Membres ; Bun pour Growth.
- Accès réseau pour installer les dépendances.
- Wrangler installé via les dépendances du projet ou appelé avec `npx`/`bunx`.
- Session Cloudflare authentifiée : `npx wrangler login`, puis `npx wrangler whoami`.
- Autorisations de déploiement Workers sur le compte hébergeant MSDN.
- Secrets de production déjà configurés dans Cloudflare (Firebase, Cloudinary, Telegram, VAPID, KomiPay, MoneyFusion et autres intégrations). Ne colle jamais les valeurs de secrets dans le code ni dans ce document.

## 1. MSDN AI Growth

Depuis la racine de l’archive extraite :

```bash
cd security/msdn-project/growth-app/MSDN_AI_GROWTH
bun install --frozen-lockfile
bun run build
bunx wrangler deploy
```

Le build lance Vite puis prépare les ressources Cloudflare. Le Worker utilise le `wrangler.toml` présent dans ce dossier.

## 2. MS Members

Depuis la racine de l’archive extraite :

```bash
cd security/msdn-project/member
npm ci
npm test
npm run build
npm run deploy
```

Le build exécute le prébuild et le contrôle du bundle avant le déploiement. `npm run deploy` utilise le script `wrangler deploy` défini dans `package.json`.

### Pool de clés Gemini pour le Studio IA

Dans les variables/secrets du Worker `msdn-membres`, tu peux configurer `GEMINI_API_KEYS` avec plusieurs clés séparées par des virgules. Le code accepte aussi `GEMINI_API_KEY` pour une clé unique.

Pour éviter de partager le même quota de projet, privilégie des clés provenant de projets Google distincts. Plusieurs clés créées dans le même projet Google ne créent pas de quota de projet indépendant. Ne remplace pas la clé existante sans avoir vérifié que la nouvelle configuration fonctionne.

## 3. Autres Workers

Les réparations de cette passe ne modifient pas les sources des six autres Workers. Il n’est pas nécessaire de les redéployer pour appliquer les correctifs Growth/Membres. Pour une future livraison de l’un d’eux, utilise sa configuration Wrangler respective :

| Worker | Dossier |
|---|---|
| MS CHOP | `shop/MS_DIGITAL_SHOP/` |
| MS Agent Studio | `shop/MS_DIGITAL_SHOP/agent-studio/` |
| MSDN Delivery | `security/msdn-project/delivery/` |
| Founder MCP | `security/msdn-project/founder-mcp/` |
| Fondateur | `security/msdn-project/founder/` |
| AI Manager | `security/msdn-project/msdn-ai-manager/` |

Chaque application est indépendante ; ne lance pas une commande Wrangler depuis un autre dossier.

## 4. Firebase

Les règles Firebase ne sont pas modifiées par cette passe ; ne les republie pas pour les correctifs Growth/Membres. Pour une modification future des règles, compare d’abord les règles de l’archive avec celles actuellement déployées, fais une sauvegarde, puis publie uniquement après examen :

```bash
cd security/msdn-project/member
npx firebase-tools deploy --only database --project ms-digital-network
```

Confirme l’ID exact du projet Firebase dans la console avant publication.

## 5. Après déploiement

Teste sur téléphone :

- Growth : reprendre une formation comportant un module terminé et un module interrompu ; vérifier que le module terminé et les autres formations restent intacts ; terminer ensuite le module interrompu.
- Membres : changer la photo de profil d’un compte gratuit ; refaire un essai avec la même image sur un second compte de test ; vérifier que les preuves de tâches conservent toujours leur quota et leur anti-doublon.
- Studio IA : tester une génération avec une clé secondaire configurée et vérifier les journaux Cloudflare en cas de quota.
- Connexion, navigation, paiements et fonctionnalités existantes avec de petites transactions de test et des références conservées.

Vérifie ensuite dans Cloudflare les versions actives, routes, cron, bindings, migrations D1, buckets R2 et journaux. Ne supprime jamais les bases D1, les buckets R2 ou les secrets pour « réparer » une erreur.

## 6. Limites à ne pas masquer

- MS Live est uniquement présenté comme « Bientôt disponible » ; streaming, cadeaux, tickets de live, co-animation et monétisation ne sont pas annoncés comme actifs.
- Le filigrane nominatif universel pour les fichiers PDF arbitraires et la billetterie événementielle QR avec contrôle anti-réutilisation ne sont pas livrés/validés dans cette archive.
- Les moyens, seuils et délais de retrait des 54 pays nécessitent validation contractuelle et tests réels avec les opérateurs. Les valeurs du PDF sont des objectifs de présentation, pas une preuve d’activation.
- Les témoignages et reçus anonymisés doivent provenir de vrais membres et de vraies transactions ; aucun contenu fictif n’est ajouté.
- Un déploiement réussi ne certifie pas à lui seul les intégrations bancaires, Firebase, e-mail, conformité, sauvegardes ou disponibilité régionale.
