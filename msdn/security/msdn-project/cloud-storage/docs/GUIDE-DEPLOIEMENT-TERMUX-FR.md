# Déploiement MSDN Cloud Storage depuis Termux

Ce guide déploie les changements actuellement présents dans le paquet : API centrale, panneau Founder et adaptateur Agent Studio. Il ne prétend pas raccorder les autres Workers tant que leurs flux d'upload/download ne sont pas adaptés.

## 1. Préparer Termux

Tape une commande à la fois :

```bash
pkg update -y
pkg install nodejs-lts openssl coreutils unzip -y
```

Active l'accès au dossier Téléchargements si ce n'est pas déjà fait :

```bash
termux-setup-storage
```

## 2. Extraire le paquet

```bash
cd ~/storage/downloads
unzip -o MSDN_CLOUD_STORAGE_FINAL_2026-12-25.zip -d ~/
```

Le dossier attendu est :

```bash
cd ~/MSDN_CLOUD_STORAGE_FINAL_2026-12-25/cloud-storage
```

## 3. Authentifier Wrangler

```bash
npx --yes wrangler login
```

Vérifie le compte connecté :

```bash
npx --yes wrangler whoami --config storage/wrangler.toml
```

Il doit s'agir du compte Cloudflare qui héberge `msdigitalnetwork.site` et les buckets R2 MSDN.

## 4. Déployer les composants adaptés

```bash
bash scripts/deploy-msdn-storage-all.sh
```

Le script déploie dans cet ordre : API centrale, jeton Worker Agent Studio, jeton administrateur du Worker Fondateur, Founder, migration D1/Agent Studio, puis Agent Studio. Les jetons sont générés localement et ne sont jamais imprimés dans le terminal.

Si la connexion expire, relance `npx --yes wrangler login`, puis relance le script. Les scripts sont idempotents pour les secrets et la migration D1 ; ils ne suppriment pas les données métier.

## 5. Contrôles après déploiement

L'API centrale doit répondre à :

```text
https://storage.msdigitalnetwork.site/health
```

Dans Founder, connecte-toi avec le compte Fondateur principal et ouvre **SYSTÈME → MSDN CLOUD STORAGE MANAGER**. Le panneau n'affiche que les applications dont l'empreinte de jeton a été enregistrée dans D1.

Dans Agent Studio, teste un petit fichier non sensible : upload, lecture/téléchargement, puis suppression explicite depuis l'interface. N'utilise pas un fichier historique comme fichier de test.

## 6. Limites à ne pas ignorer

- `ms-agent-studio` est l'application de fichiers réellement adaptée dans cette livraison.
- `msdn-fondateur` reçoit un jeton administrateur pour son panneau de contrôle ; il n'est pas inscrit comme client d'upload.
- Les autres applications sont inventoriées et leurs sources disponibles ont un paramètre d'URL commun, mais leurs handlers de fichiers ne sont pas encore adaptés. Ne les déclare pas actives dans le registre.
- Les transferts de reprise vers Cloudinary ou Firebase nécessitent encore un adaptateur fournisseur par application. L'API sait garder les jobs en attente, mais une tâche en file n'est pas un transfert exécuté.
- La capacité disponible n'est pas calculée à partir du nombre d'objets ; le panneau l'indique comme non communiquée.
- Aucun fichier original, compte, montant ou historique de paiement ne doit être supprimé pendant cette phase.
