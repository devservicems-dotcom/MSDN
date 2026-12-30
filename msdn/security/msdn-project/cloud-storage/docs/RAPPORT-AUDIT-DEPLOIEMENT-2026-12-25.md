# Rapport d'audit et déploiement — MSDN Cloud Storage

**Date : 25 décembre 2026**  
**Compte Cloudflare vérifié :** compte développeur MS Digital Network  
**Portée :** inventaire Cloudflare réel, création de la couche centrale R2/D1, déploiement d'un Worker indépendant, préparation du raccordement applicatif.

## 1. Résumé vérifié

| Élément | Résultat |
|---|---|
| API commune `msdn-storage-api` | Déployée sur Cloudflare, version active 100 % |
| Domaine `storage.msdigitalnetwork.site` | Attaché au Worker, état activé confirmé par l'API Cloudflare |
| workers.dev | Activé et confirmé |
| D1 `msdn-storage-catalog` | Créé ; schéma `storage_*` installé |
| Buckets R2 existants | 7 réutilisés, aucun supprimé |
| Inventaire R2 | 8 objets observés sur 3 buckets ; aucun objet métier modifié |
| Test R2 | PUT, relecture, comparaison des octets + SHA-256, suppression du seul objet témoin : réussis |
| Test D1 | Tables et requêtes SELECT confirmées |
| Raccordement des applications | Source Agent Studio adaptée; aucun jeton client encore provisionné à la dernière vérification. Les 14 autres flux ne sont pas raccordés |
| Panneau Founder | Interface et proxy de session ajoutés dans les sources locales; non déployés |
| Agent Studio | Adaptateur Cloudinary/R2 et migration D1 ajoutés dans les sources locales; migration de suivi appliquée manuellement sur D1 distant; code applicatif non déployé |

## 2. Ressources Cloudflare constatées

### R2 — 7 buckets existants, réutilisés

- `ms-agent-studio-files`
- `ms-code-ai-uploads`
- `ms-manga-media`
- `msdn-delivery-evidence`
- `msdn-growth-assets`
- `msdn-media-storage`
- `msdn-vcf-storage`

Inventaire observé via l'API R2 :

| Bucket | Objets | Octets observés |
|---|---:|---:|
| ms-agent-studio-files | 3 | 40 292 |
| ms-code-ai-uploads | 4 | 7 381 |
| msdn-vcf-storage | 1 | 12 704 613 |
| autres 4 buckets | 0 | 0 |
| **Total** | **8** | **12 752 286** |

Le total porte sur l'inventaire retourné par l'API pendant cet audit. Il ne constitue pas un indicateur de capacité libre du compte.

### D1 / KV

Avant création, 6 bases D1 et 3 espaces KV existaient. Une base D1 supplémentaire a été créée :

- Nom : `msdn-storage-catalog`
- UUID : `a9c2de0f-8219-482f-88b5-b2f710600c88`
- Région primaire : WEUR
- Tables créées : `storage_clients`, `storage_objects`, `storage_jobs`, `storage_events`, plus les index associés.

Les trois KV existants n'ont pas été modifiés. KV n'est pas utilisé comme registre de fichiers : les métadonnées relationnelles et états de reprise sont dans D1.

## 3. Applications auditées

Les bindings et configurations distantes des Workers ont été lus. Le tableau est un état observé au début de l'intervention, et non une déclaration d'intégration finale.

| Worker | Stockage déjà lié avant l'intervention | État du raccordement à l'API commune |
|---|---|---|
| `msdn-membres` | R2 VCF + preuves livraison, D1 Growth et Cloudinary/Firebase | Non raccordé |
| `msdn-fondateur` | R2 VCF, D1 Growth, services Membres/Growth | Proxy de gestion ajouté aux sources; secret admin et déploiement encore à faire |
| `msdn-ai-growth` | R2 Growth assets + D1 | Non raccordé |
| `ms-agent-studio` | R2 Studio files + D1 | Adaptateur Cloudinary/R2 ajouté aux sources; secret et déploiement encore à faire |
| `ms-chop` | Cloudinary/Firebase, pas de R2 binding | Non raccordé |
| `khadija-ai` | Workers AI + D1, pas de R2 binding | Non raccordé |
| `msdn-ai-manager` | Workers AI + D1, pas de R2 binding | Non raccordé |
| `msdn-delivery` | Services Membres et Shop, pas de R2 binding | Non raccordé |
| `msdn-founder-mcp` | Services/API internes, pas de R2 binding | Non raccordé |
| `ms-code-ai` | Bucket R2 existant sans binding Worker | Non raccordé |
| `ms-manga-api` | Bucket manga existant | Non raccordé |
| `ms-manga-quiz` | Bucket manga existant | Non raccordé |
| `ms-video-ai` | Pas de binding R2 observé | Non raccordé |
| `ms-digital-shop` | Pas de binding R2 observé | Non raccordé |
| `msdn-growth-system` | Bucket Growth existant | Non raccordé |

**Applications auditées : 15 Workers identifiés.** Le code source de MS AGENT STUDIO contient maintenant le raccordement secondaire Cloudinary/R2; le proxy et le panneau Founder sont ajoutés aux sources. Aucun de ces deux Workers applicatifs n'a été redéployé pendant cette session et aucun jeton client n'est provisionné à la dernière vérification. Les autres flux de fichiers ne sont pas encore raccordés.

## 4. API de stockage commune mise en place

Le Worker `msdn-storage-api` est actif à 100 % avec :

- D1 `msdn-storage-catalog` ;
- les 7 bindings R2 existants ;
- journaux d'invocation persistants activés ;
- hostname `storage.msdigitalnetwork.site` activé ;
- `workers.dev` également activé.

Le code source fourni dans `storage/worker.js` prévoit :

- `/health` pour le test D1/R2 ;
- `/v1/fallback/upload` pour un upload secondaire après erreur primaire ou une copie miroir explicitement demandée ;
- `/v1/objects/{id}` pour le téléchargement privé vérifiant l'application et le propriétaire ;
- `/v1/jobs/claim` et `/v1/jobs/{id}/complete` pour la reprise par un adaptateur spécifique au fournisseur principal ;
- `/v1/manager/summary`, `/pending`, `/verify`, `/repair-references` et `/retry` pour la gestion Founder.

Chaque fichier est associé à une référence et une empreinte SHA-256. Les uploads sont idempotents via une clé fournie par l'application. Les objets R2 sont privés, avec `private, no-store`. La source locale du Worker fixe la limite à 50 Mio. La version active observée sur Cloudflare lors de la dernière lecture utilise encore 25 Mio : redéployer la source locale avec le script pour appliquer le changement.

## 5. Sécurité et intégrité

- Aucun secret existant n'a été lu ou affiché.
- Les applications doivent utiliser des secrets Worker séparés ; l'API ne stocke que le SHA-256 de chaque jeton.
- Le propriétaire doit provenir de la session vérifiée dans le Worker appelant, jamais d'une donnée client non vérifiée.
- Les téléchargements sont authentifiés et limités à l'application + au propriétaire associés.
- Les fichiers sont relus après PUT et vérifiés en taille et SHA-256.
- Aucune donnée historique, transaction, compte, original R2 ou bucket n'a été supprimé ou déplacé.
- Le seul objet supprimé était le fichier témoin créé temporairement pendant le test R2.

## 6. Services Cloudflare retenus

| Service | Décision et usage |
|---|---|
| R2 | Utilisé pour les fichiers secondaires, avec les buckets existants |
| D1 | Utilisé pour le catalogue, les références, l'idempotence, les jobs et les événements |
| Workers | API commune déployée |
| KV | Existant, conservé pour les usages de configuration/cache existants ; non substitué à D1 |
| Workers AI | Déjà présent sur certains Workers IA ; non requis pour le stockage |
| AI Gateway | Non activé : aucun besoin dans le chemin de stockage |
| Queues | Non créées : les adaptateurs de reprise ne sont pas encore raccordés ; D1 conserve les jobs |
| Durable Objects | Non créés : pas de coordination à état partagé requise pour cette première version |

## 7. Tests

| Test | Résultat |
|---|---|
| Lecture configuration Worker et de ses bindings | Réussie |
| Contrôle Cloudflare du déploiement API à 100 % | Réussi |
| Contrôle `workers.dev` activé | Réussi |
| Contrôle domaine personnalisé activé | Réussi |
| Existence des 4 tables D1 de stockage | Réussie |
| Requête SQL D1 | Réussie |
| Upload objet témoin R2 | Réussi |
| Relecture octet par octet et SHA-256 du témoin | Réussie |
| Suppression du témoin temporaire uniquement | Réussie |
| Syntaxe locale Worker (`node --check`) | Réussie |
| Syntaxe du client et exemple ES module | Réussie |
| Syntaxe du script de provisionnement (`bash -n`) | Réussie |
| Appel HTTP externe `/health` via le domaine personnalisé | Non exécuté depuis l'outil Cloudflare disponible |
| Upload réel via Agent Studio | Non testé : code local adapté mais jeton non provisionné et Worker applicatif non redéployé |
| Reprise réelle vers Cloudinary après rétablissement | Non testée : job enregistré, mais adaptateur de reprise Cloudinary à compléter |
| UI du gestionnaire Founder | Ajoutée aux sources locales, non déployée |
| Typecheck Agent Studio ciblé | Réussi avec stubs d'environnement ; compilation Vite complète non effectuée |
| Tests statiques de l'adaptateur Agent Studio | Réussis |

## 8. Points bloquants restants

1. Les jetons clients ne sont pas encore provisionnés. La dernière lecture D1 confirme 0 client, 0 fichier, 0 job et 0 événement dans le nouveau catalogue à ce stade. Le script `scripts/provision-storage-clients.sh` génère les jetons sur l'appareil, les pousse en tant que secrets Wrangler et n'inscrit dans D1 que leurs empreintes SHA-256. Les secrets n'ont pas été provisionnés par cette session. La tentative de création par l'API de gestion a été refusée par un contrôle de sécurité; aucun contournement n'a été tenté.
2. Chaque Worker doit appeler l'adaptateur autour de son propre upload primaire et enregistrer la référence `storageRef` dans sa base métier. Ce travail nécessite l'intégration source propre à chaque app, non réalisée pour les 15 Workers.
3. Les retentatives vers le stockage primaire réclament un adaptateur fournisseur par application. L'API sait enregistrer et revendiquer les jobs ; elle ne peut pas réexécuter seule un upload Cloudinary/Firebase sans ces adaptateurs.
4. Le panneau visuel « MSDN CLOUD STORAGE MANAGER » et son proxy Firebase Founder sont ajoutés aux sources locales. Ils restent à compiler et déployer depuis Termux. Le jeton admin n'est pas encore installé sur le Worker Founder.
5. L'API R2 ne donne pas une capacité maximale universelle libre dans le simple inventaire des objets. Afficher une capacité estimée serait trompeur ; le rapport et l'API renvoient cette information comme indisponible.

## 9. Déploiements effectifs

- **Déployé :** `msdn-storage-api` (Worker dédié), version active Cloudflare à 100 %, dernier identifiant de déploiement confirmé par diagramme Cloudflare `94989c0d-a8c9-4b3e-b927-43b2abcf184f`. La source locale plus récente doit encore être redéployée; la version distante précédemment lue avait une limite de 25 Mio.
- **Activé :** `storage.msdigitalnetwork.site` vers `msdn-storage-api` ; état confirmé via API Cloudflare.
- **Activé :** sous-domaine `workers.dev` du Worker.
- **Modifié :** nouveau D1 de stockage et son schéma.
- **Non redéployés dans cette phase :** les Workers applicatifs `msdn-membres`, `ms-chop`, `msdn-fondateur`, `msdn-ai-growth`, `khadija-ai`, `ms-agent-studio`, `msdn-ai-manager`, `msdn-delivery`, `msdn-founder-mcp`, `ms-code-ai`, `ms-manga-api`, `ms-manga-quiz`, `ms-video-ai`, `ms-digital-shop`, `msdn-growth-system`. Founder et Agent Studio ont des changements source préparés, mais doivent encore être compilés et déployés depuis Termux.

**Conclusion :** l'infrastructure centrale de stockage secondaire est créée et déployée. Le basculement automatique n'est pas encore opérationnel à l'échelle de l'ensemble MSDN : il devient actif application par application après provisionnement des jetons, raccordement du callback primaire et enregistrement des références dans les bases métier. Aucune fausse confirmation de migration ou de sauvegarde n'est émise.
