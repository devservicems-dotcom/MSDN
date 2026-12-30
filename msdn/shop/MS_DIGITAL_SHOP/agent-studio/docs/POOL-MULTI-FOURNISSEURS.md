# Pool automatique multi-fournisseurs — MS Agent Studio

## Activation par membre

1. Ouvrir **Paramètres** dans MS Agent Studio.
2. Activer **Pool automatique multi-fournisseurs**. L'option est désactivée par défaut.
3. Ouvrir **Mes connexions** et ajouter autant de connexions API que nécessaire, y compris plusieurs clés pour un même fournisseur.
4. Tester chaque connexion afin que les modèles compatibles soient ajoutés au catalogue.

## Ordre d'essai

Les modèles principaux et les modèles de secours sélectionnés explicitement dans la configuration de l'agent sont essayés en premier. Le pool ajoute ensuite les connexions compatibles de l'utilisateur :

- les clés API distinctes du fournisseur du modèle principal sont parcourues l'une après l'autre ;
- si Groq est le fournisseur principal, Gemini est le groupe de secours suivant ;
- les autres fournisseurs compatibles suivent, selon le classement du catalogue (compatibilité, disponibilité et coût admissible).

Les appels sont séquentiels, pas simultanés. Lorsqu'une erreur de quota, de clé, de crédit ou une panne temporaire est reconnue au niveau de la connexion, cette connexion est écartée pour la mission en cours et la suivante est essayée. Le contexte de conversation est conservé.

## Sécurité et limites

- Les connexions API restent propres au compte du membre : aucun secret n'est partagé entre comptes.
- Les clés restent dans le coffre chiffré existant ; la nouvelle préférence n'enregistre qu'un booléen dans `user_settings`.
- Les règles « gratuit uniquement », le plafond mensuel et la limite par agent restent appliqués à chaque candidat.
- Les modèles inconnus en coût ne sont pas ajoutés automatiquement en mode pool.
- Si l'option est désactivée, un agent en mode manuel n'utilise que son modèle principal et ses secours choisis. Un agent déjà en routage automatique garde son routage automatique individuel.

## Migration et déploiement

La migration `migrations/0003_user_settings_provider_failover.sql` ajoute `provider_failover_enabled`, avec `0` par défaut pour tous les comptes existants. Appliquer les migrations D1 avant ou pendant le déploiement du Worker :

Depuis le dossier `agent-studio` (pas depuis la racine de l'archive), lance d'abord :

```bash
npm install
npx wrangler login
npm run cf:migrations:list
npm run cf:migrate
npm run build
npx wrangler deploy
```

Pour une publication en une seule commande, après avoir installé les dépendances et connecté le bon compte Cloudflare :

```bash
npm run cf:deploy
```

`cf:deploy` applique maintenant toutes les migrations D1 **avant** le build et le déploiement. Si l'écran affiche encore `no such column: provider_failover_enabled`, cela signifie que le Worker utilise une base D1 différente ou que la migration `0003` n'a pas été appliquée à la base liée à ce déploiement. Vérifie le `database_id` dans `wrangler.jsonc` et le résultat de `npm run cf:migrations:list`.


### Erreurs de clé et bascule

Les refus de service (Google `PERMISSION_DENIED` / `SERVICE_DISABLED`), clés invalides, crédits épuisés et quotas globaux sont maintenant classés comme erreurs de connexion : les autres modèles attachés à la même clé ne sont pas retentés pendant la même mission. Le routeur passe à la connexion suivante, sous réserve des règles « gratuit uniquement », du plafond mensuel et des limites par agent. Les erreurs propres à un seul modèle n'écartent que ce modèle.
