# Matrice de raccordement applicatif

| Worker | Bucket R2 proposé | État observé au départ | Raccordement code restant |
|---|---|---|---|
| msdn-membres | msdn-media-storage | VCF + preuves livraison déjà liés à d'autres buckets | Relier photos, pièces jointes et uploads après succès du stockage actuel |
| msdn-fondateur | msdn-media-storage | VCF déjà lié | Proxy Founder de gestion + stockage docs fondateur |
| msdn-ai-growth | msdn-media-storage | R2 Growth déjà lié (bucket primaire distinct) | Relier imports / médias supplémentaires et reprise fournisseur |
| ms-agent-studio | msdn-media-storage | R2 Studio déjà lié (bucket primaire distinct) | Harmoniser les uploads Cloudinary et les références de projets |
| ms-chop | msdn-media-storage | Cloudinary sans R2 binding | Ajouter fallback pour images/produits numériques côté Worker |
| khadija-ai | msdn-media-storage | AI + D1, aucun R2 binding | Relier pièces jointes et fichiers générés côté Worker |
| msdn-ai-manager | msdn-media-storage | D1 + AI, aucun R2 binding | Relier sorties IA et documents |
| msdn-delivery | msdn-media-storage | Le Worker Delivery délègue actuellement aux services Membres/Shop | Relier les preuves de livraison en gardant les références existantes |
| msdn-founder-mcp | msdn-media-storage | Aucun R2 binding | Appels authentifiés seulement si le MCP manipule des fichiers |
| ms-code-ai | msdn-media-storage | Bucket R2 historique existant, binding absent | Relier fichiers de projets / uploads |
| ms-manga-api | msdn-media-storage | Bucket Manga historique distinct | Relier médias manga si utilisés par cette API |
| ms-manga-quiz | msdn-media-storage | Bucket Manga historique distinct | Relier médias pédagogiques |
| ms-video-ai | msdn-media-storage | Bucket partagé proposé | Relier les sorties vidéo seulement si R2 convient aux volumes |
| ms-digital-shop | msdn-media-storage | Bucket partagé proposé | Vérifier que ce Worker gère bien les fichiers avant raccordement |
| msdn-growth-system | msdn-media-storage | Bucket Growth historique distinct | Relier imports et pièces jointes si manipulés par ce Worker |

Le bucket secondaire commun est `msdn-media-storage` pour éviter de réutiliser par erreur le même bucket que le stockage R2 primaire déjà lié à certaines applications. Les autres buckets restent intacts pour leurs usages et leurs données historiques. La colonne « bucket proposé » est une cartographie d'architecture, pas une affirmation de raccordement en production. Le provisionnement des jetons permet aux Workers d'être authentifiés ; les adaptateurs spécifiques restent à intégrer et tester pour chaque flux de fichiers.


## État du code et des déploiements après préparation

- `ms-agent-studio` : adaptateur côté Worker ajouté dans `src/lib/cloudflare/msdn-storage.server.ts` et appelé par `storage.server.ts`; miroir après upload primaire, repli sur R2 après panne, récupération secondaire si le primaire ne répond pas et suppression explicite du secondaire après suppression primaire confirmée. Le champ `msdn_storage_id` existe sur D1 distant; le déploiement du Worker applicatif et le secret restent à faire.
- `msdn-fondateur` : proxy Firebase vérifiant le fondateur principal et interface « MSDN CLOUD STORAGE MANAGER » ajoutés dans les sources locales; le jeton admin et le déploiement restent à faire.
- `member`, `delivery`, `founder-mcp`, `msdn-ai-manager`, `MSDN_AI_GROWTH` et le Worker MS CHOP ont reçu le paramètre de base API dans les fichiers Wrangler disponibles, mais leurs handlers de fichiers ne sont pas raccordés.
- `khadija-ai`, `ms-code-ai`, `ms-manga-api`, `ms-manga-quiz`, `ms-video-ai`, `ms-digital-shop` et `msdn-growth-system` n'ont pas de source Worker modifiable complète dans l'archive. Aucun secret n'est provisionné pour ces apps.

Le script de provisionnement est volontairement limité à Agent Studio et au contrôle Founder afin que le panneau n'annonce pas les 15 apps comme raccordées alors que leurs adaptateurs ne le sont pas.
