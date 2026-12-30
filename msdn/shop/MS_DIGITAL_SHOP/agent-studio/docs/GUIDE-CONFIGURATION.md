# Guide de configuration

## 1. Connexion

La connexion à MS AGENT STUDIO se fait uniquement avec un compte MS DIGITAL NETWORK vérifié. Le premier compte MSDN créé reçoit le rôle administrateur; les comptes suivants reçoivent le rôle membre. Les comptes existants dont l’adresse correspond à l’adresse MSDN vérifiée sont associés automatiquement, sans supprimer leur profil ni leurs données.

La connexion et la récupération du mot de passe se gèrent auprès de MS DIGITAL NETWORK. L’application ne propose pas d’inscription, de connexion locale par mot de passe ni de réinitialisation par e-mail.

## 2. Variables et secrets du Worker

| Variable / secret                              | Utilité                                     | Obligatoire ?                     |
| ---------------------------------------------- | ------------------------------------------- | --------------------------------- |
| `SECRETS_ENCRYPTION_KEY`                       | Chiffrement serveur des clés fournisseurs   | Oui, avant d'enregistrer des clés |
| `APP_ORIGIN`                                   | Domaine public du studio                    | Oui en production                 |
| `MSDN_FIREBASE_PROJECT_ID`                     | Projet Firebase MSDN (`ms-digital-network`) | Pour la connexion MSDN            |
| `MSDN_FIREBASE_WEB_API_KEY`                    | Clé Web Firebase MSDN                       | Pour la connexion MSDN            |
| `CLOUDINARY_CLOUD_NAME`                        | Nom du compte Cloudinary                    | Pour les médias publics           |
| `CLOUDINARY_API_KEY` / `CLOUDINARY_API_SECRET` | Accès serveur Cloudinary                    | Pour les médias publics           |

Copiez `.dev.vars.example` vers `.dev.vars` en local. En production, utilisez les secrets Worker pour les identifiants sensibles. Ne mettez pas de secret dans le dépôt Git, dans le navigateur ou dans `wrangler.jsonc`.

**Important :** conservez une copie sûre de `SECRETS_ENCRYPTION_KEY`. La remplacer sans procédure de re-chiffrement rendrait les clés fournisseurs déjà stockées illisibles.

## 3. Connexion MSDN

L'authentification MSDN s'appuie sur Firebase : le Worker vérifie le jeton signé et lie l'identité au compte du studio. Un e-mail MSDN vérifié est requis. Renseignez le projet et la clé Web Firebase dans les variables correspondantes et testez la connexion avec un compte MSDN avant de communiquer la plateforme aux membres.

## 4. Fournisseurs IA

Chaque membre ajoute ses propres connexions et clés depuis Fournisseurs IA. La gratuité, les modèles disponibles et les quotas dépendent des conditions actuelles de chaque fournisseur. Le studio ne contourne pas les quotas et n'offre pas d'appels illimités.

## 5. Stockage des fichiers

Les fichiers standards sont conservés dans R2, avec contrôle du propriétaire à chaque téléchargement. Les médias envoyés vers Cloudinary sont uniquement ceux dont le chemin contient `public-media/`; ils sont publics et ne doivent pas contenir d'informations privées. Limite actuelle : 50 Mo par fichier.

## 6. Runner

Le runner est un service séparé pour les tâches terminal, FFmpeg et capture navigateur. Voir `runner/README.md`. Il nécessite son propre hébergement HTTPS et sa propre configuration. L'application web n'exécute pas silencieusement Termux sur le téléphone d'un membre.
