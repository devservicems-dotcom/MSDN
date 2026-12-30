# MSDN Cloud Storage — Guide d'intégration

## 1. Architecture déployée

- API commune : `https://storage.msdigitalnetwork.site`
- Worker : `msdn-storage-api`
- Catalogue des métadonnées : D1 `msdn-storage-catalog`
- Buckets R2 conservés : `msdn-media-storage`, `ms-agent-studio-files`, `ms-code-ai-uploads`, `ms-manga-media`, `msdn-delivery-evidence`, `msdn-growth-assets`, `msdn-vcf-storage`.
- Les fichiers privés sont écrits avec `cache-control: private, no-store` et téléchargés via un endpoint authentifié.

## 2. Provisionner les accès applicatifs

Prérequis Termux : Node.js/npm, OpenSSL, coreutils et Wrangler connecté au même compte Cloudflare.

Depuis le dossier extrait :

```bash
pkg install nodejs-lts openssl coreutils -y
npm install -g wrangler
npx wrangler login
bash scripts/provision-storage-clients.sh --all
```

Le script génère un jeton aléatoire distinct par Worker, le transmet directement à `wrangler secret put`, puis ne conserve dans D1 que son SHA-256. Il n'affiche pas la valeur des jetons.

Provisionnement isolé :

```bash
bash scripts/provision-storage-clients.sh --one ms-chop
bash scripts/provision-storage-clients.sh --admin
```

Le script `--all` installe aussi le jeton administrateur pour le Worker `msdn-fondateur`.

## 3. Intégration primaire puis secours R2

Importer `storage/storage-client.js` dans le code serveur de chaque Worker. Appeler `savePrimaryWithR2Fallback()` autour de l'upload principal existant.

- Succès primaire : conserver la référence et le comportement actuel. Le helper peut effectuer une copie R2 en miroir ; une erreur de copie secondaire ne doit pas faire échouer le fichier primaire.
- Échec primaire : le helper tente R2. Si R2 confirme l'écriture et la relecture avec SHA-256, la référence R2 est retournée comme secours.
- Après un secours R2 réussi, enregistrer `storageRef` dans la base existante de l'application. Sans cette étape, le fichier est présent mais l'application ne sait pas le retrouver depuis son interface.
- La nouvelle tentative vers le fournisseur principal nécessite un adaptateur propre à ce fournisseur. Les jobs sont revendiqués avec `claimRetryJobs()` puis clos avec `completeRetryJob()` après une vraie tentative ; ne jamais les marquer réussis sans confirmation du fournisseur.

Un exemple serveur se trouve dans `integrations/worker-upload.example.js`.

## 4. API disponible

- `GET /health` : test D1/R2, sans jeton.
- `POST /v1/fallback/upload` : sauvegarde R2 après échec du primaire ou miroir explicite.
- `GET /v1/objects/{id}?ownerUid=...` : téléchargement privé après contrôle app + propriétaire.
- `POST /v1/jobs/claim` et `POST /v1/jobs/{id}/complete` : protocole de reprise par adaptateur.
- `GET /v1/manager/summary`, `GET /v1/manager/pending`, `POST /v1/manager/verify`, `POST /v1/manager/repair-references`, `POST /v1/manager/retry` : API de gestion, réservée au jeton administrateur.

## 5. Sécurité et limites

- Les jetons restent des secrets Worker ; ne jamais les placer dans HTML, JS client, URL ou application mobile.
- Le serveur appelant doit dériver `ownerUid` d'une session vérifiée. Ne jamais accepter directement un propriétaire envoyé par le navigateur.
- Taille d'upload actuellement limitée à 25 Mio ; types MIME filtrés côté serveur.
- Aucun bucket n'est public ; CORS n'est pas activé sur R2 ; l'API est pensée pour des appels Worker-à-Worker.
- Aucune suppression des originaux n'est faite.
- Les opérations de réparation ne recréent pas des données manquantes à l'aveugle.
- Les jobs de reprise sont stockés dans D1. Aucun Queue/DO n'a été activé car aucun consommateur adapté n'est encore configuré.

## 6. Points non automatisés par le déploiement de l'API

L'installation de l'API commune ne remplace pas les appels upload propres à chaque application. Il faut brancher chaque callback actuellement utilisé (Cloudinary, Firebase ou autre) à l'adaptateur en conservant les validations et règles métier. Le panneau visuel « MSDN CLOUD STORAGE MANAGER » dans Founder nécessite encore un proxy authentifié par la session Founder et son interface. La capacité maximale libre R2 n'est pas fournie par la liste d'objets ; le panneau ne doit donc pas inventer une capacité.
