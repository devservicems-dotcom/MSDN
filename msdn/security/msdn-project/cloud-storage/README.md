# MS DIGITAL NETWORK — Cloud Storage

Kit de l'infrastructure de stockage secondaire Cloudflare R2 et des intégrations source disponibles.

## Déjà vérifié sur Cloudflare

- API centrale `msdn-storage-api` déployée sur Cloudflare.
- Domaine `https://storage.msdigitalnetwork.site` attaché et activé.
- D1 `msdn-storage-catalog` créé avec les tables `storage_*`.
- Les sept buckets R2 existants sont liés à l'API centrale et conservés.
- Un fichier témoin R2 a été écrit, relu, vérifié puis supprimé.

Le code local de `storage/worker.js` est la version source à redéployer par le script : la version actuellement observée sur Cloudflare est antérieure à certaines corrections locales (notamment la limite de taille).

## Contenu

- `storage/worker.js` : code source de l'API centrale.
- `storage/0001_storage_schema.sql` : schéma D1 central.
- `storage/storage-client.js` : client Worker-à-Worker.
- `storage/wrangler.toml` : bindings D1/R2 de l'API centrale.
- `scripts/provision-storage-clients.sh` : crée les secrets individuels sans afficher les valeurs. `--all` ne provisionne que l'adaptateur réellement présent (`ms-agent-studio`) et le jeton de contrôle Founder.
- `scripts/deploy-msdn-storage-all.sh` : redéploie l'API centrale et les deux surfaces modifiées (Founder et Agent Studio).
- `project/msdn_work/` : sources MSDN incluses dans l'archive; seuls les fichiers annotés dans le rapport sont modifiés pour ce chantier.
- `docs/` : guide, matrice et rapport.

## État honnête

L'infrastructure centrale est déployée, mais les 15 applications ne sont pas toutes raccordées. Le code Agent Studio contient un adaptateur secondaire Cloudinary/R2; le panneau Founder est préparé. Les autres Workers ont été audités et leurs variables d'URL préparées dans les sources disponibles, mais ils ne possèdent pas encore tous les adaptateurs qui entourent leurs uploads et téléchargements. Ils ne doivent donc pas être déclarés actifs dans le registre tant que ces intégrations et leurs tests ne sont pas terminés.

Les clés existantes, les comptes, les fichiers originaux, les montants et les transactions historiques ne sont pas supprimés ni remplacés par ces scripts. Les jetons sont générés localement par OpenSSL, envoyés à Wrangler sur l'entrée standard et seules leurs empreintes SHA-256 sont stockées dans D1.
