# Déploiement Cloudflare — MS AGENT STUDIO

Cette version utilise **Cloudflare Workers + D1 + R2**, avec **Cloudinary optionnel pour les médias publics**. Elle ne nécessite pas Supabase ni Lovable Cloud.

## 1. Préparer les ressources Cloudflare

Depuis la racine du projet, dans un terminal avec Node.js et npm :

```bash
npm install
npx wrangler login
npx wrangler d1 create ms-agent-studio-db
npx wrangler r2 bucket create ms-agent-studio-files
```

La commande D1 renvoie un `database_id`. Remplacez `REMPLACEZ_PAR_ID_D1` dans `wrangler.jsonc` par cet identifiant. Vérifiez que le nom du bucket correspond exactement à `ms-agent-studio-files`.

## 2. Configurer les variables et secrets

Copiez `.dev.vars.example` en `.dev.vars` pour le développement local. Générez une clé aléatoire longue pour `SECRETS_ENCRYPTION_KEY` et conservez-la en lieu sûr : changer cette clé rendrait illisibles les clés fournisseurs déjà enregistrées.

Configurez les secrets de production :

```bash
npx wrangler secret put SECRETS_ENCRYPTION_KEY
npx wrangler secret put MSDN_FIREBASE_WEB_API_KEY
npx wrangler secret put CLOUDINARY_CLOUD_NAME
npx wrangler secret put CLOUDINARY_API_KEY
npx wrangler secret put CLOUDINARY_API_SECRET
```

`MSDN_FIREBASE_WEB_API_KEY` et `MSDN_FIREBASE_PROJECT_ID` sont nécessaires à l'unique mode de connexion, via un compte MS DIGITAL NETWORK vérifié. `CLOUDINARY_*` ne sont requis que si vous choisissez le stockage Cloudinary. N'ajoutez jamais les secrets dans Git ou dans le fichier `wrangler.jsonc`.

## 3. Appliquer le schéma D1

```bash
npx wrangler d1 migrations apply ms-agent-studio-db --remote
```

Cette commande applique `migrations/0001_initial.sql`, qui crée les tables de comptes, profils, rôles, fournisseurs, agents, projets, conversations, tâches, réglages et index. Les 18 Skills intégrés sont inclus dans la migration.

Pour l'environnement local, utilisez `--local` à la place de `--remote`.

## 4. Construire et publier

```bash
npm run build
npx wrangler deploy
```

Le premier compte créé reçoit le rôle administrateur. Créez ce compte avant de communiquer l'adresse publique.

Ajoutez ensuite votre domaine dans Cloudflare → Workers & Pages → `ms-agent-studio` → Settings → Domains & Routes. Le domaine par défaut configuré dans `wrangler.jsonc` est `agents.msdigitalnetwork.site`; adaptez `APP_ORIGIN` si vous utilisez une autre adresse.

## 5. Stockage R2 et Cloudinary

- Les fichiers privés et pièces jointes vont dans le bucket R2 `ms-agent-studio-files`.
- Pour envoyer un média vers Cloudinary, le chemin du fichier doit contenir le segment `public-media/`, par exemple `USER_ID/public-media/visuels/logo.png`.
- Les médias transférés à Cloudinary sont **publics**. Ne placez jamais de documents privés, clés, captures confidentielles ou pièces jointes sensibles dans ce dossier.
- Les autres chemins restent dans R2 et sont servis après vérification de la session utilisateur.
- Limite d'envoi actuelle : 50 Mo par fichier.

## 6. Vérifications après publication

1. Ouvrez l'URL HTTPS et créez le premier compte administrateur.
2. Déconnectez-vous puis reconnectez-vous.
3. Créez un projet et téléversez un fichier ordinaire; vérifiez qu'il est stocké dans R2.
4. Configurez Cloudinary puis téléversez un fichier de test non confidentiel sous `public-media/`.
5. Vérifiez la réinitialisation du mot de passe après configuration de Resend.
6. Testez ensuite un fournisseur IA avec une clé personnelle et des quotas adaptés.

## 7. Limites de cette archive

Le code et le schéma ont été migrés et contrôlés statiquement dans l'environnement de préparation. Un build complet, une connexion à un compte Cloudflare réel, la création des ressources sur votre compte et un test réel Cloudinary/Resend nécessitent vos propres accès et n'ont pas été effectués ici. Les clés et l'identifiant D1 ne sont volontairement pas fournis dans l'archive.


## Réparation de la base D1 — pool multi-fournisseurs

Si Paramètres affiche `D1_ERROR: no such column: provider_failover_enabled`, le Worker déployé utilise une base D1 où la migration `0003_user_settings_provider_failover.sql` n'a pas été appliquée.

Depuis `shop/MS_DIGITAL_SHOP/agent-studio` :

```bash
npm install
npx wrangler login
npm run cf:migrations:list
npm run cf:migrate
npm run cf:migrations:list
npm run build
npx wrangler deploy
```

Vérifie que `wrangler.jsonc` contient bien l'identifiant de la base utilisée par ton Worker de production. N'exécute pas la migration sur une autre base par erreur.


## Diagnostic des erreurs relevées sur mobile

- `D1_ERROR: no such column: provider_failover_enabled` : la migration `0003_user_settings_provider_failover.sql` n'a pas été appliquée à la base D1 utilisée par le Worker actuellement déployé. Depuis ce dossier, exécutez `npm install`, puis `npm run cf:migrate`, vérifiez `npm run cf:migrations:list`, puis déployez avec `npm run cf:deploy`. Confirmez que `wrangler.jsonc` pointe vers le bon `database_id`.
- `HTTP 403 PERMISSION_DENIED` Gemini / `Permission denied on the service` : le code identifie désormais ce cas comme une permission du service entier et saute la connexion pour le reste de la mission. Il faut aussi activer l'API Google Generative Language pour le projet de cette clé et vérifier ses restrictions dans Google AI Studio / Google Cloud. Une autre clé du même projet ne corrigera pas une API désactivée au niveau du projet.
- `HTTP 402` ou message de crédit épuisé (OpenRouter/Hugging Face, etc.) : il s'agit du solde ou de la facturation du compte fournisseur. Le routeur écarte la connexion et essaie une autre clé/fournisseur si elle existe et si les règles de dépense l'autorisent ; il ne contourne pas le quota ou le paiement du fournisseur.
- `Connexion introuvable` : la liste pouvait conserver des modèles associés à une ancienne connexion supprimée. Le chat nettoie maintenant ces modèles orphelins à la prochaine exécution ; la suppression d'une connexion supprime aussi ses modèles et références d'agents.
- Génération d'images/vidéos : `generate_media` exige un modèle découvert avec `image_gen` ou `video_gen` et un fournisseur compatible avec l'API média OpenAI utilisée par cette version. Une connexion Gemini seule n'est pas automatiquement compatible avec cet endpoint ; ajoutez une connexion média compatible et testez-la.
