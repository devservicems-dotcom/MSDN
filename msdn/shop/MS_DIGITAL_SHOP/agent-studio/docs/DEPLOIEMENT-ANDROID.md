# Utiliser MS AGENT STUDIO depuis Android

Le site est conçu pour être utilisé depuis Chrome ou un navigateur Android. Le déploiement initial se fait dans un environnement contenant Node.js/npm et Wrangler. Termux peut servir de terminal local pour installer les outils, modifier les fichiers et lancer les commandes, sous réserve des limites Android et de la disponibilité des paquets.

## Déploiement

1. Téléchargez et décompressez le ZIP du projet.
2. Ouvrez le dossier dans Termux.
3. Installez une version récente de Node.js et npm compatible avec les dépendances du projet.
4. Suivez les étapes du fichier `DEPLOIEMENT-CLOUDFLARE.md`.
5. Connectez Wrangler à votre compte Cloudflare, créez D1 et R2 et configurez les secrets.

Le premier déploiement peut être plus simple depuis un environnement Linux/PC si Android interrompt les processus ou manque de mémoire. Aucun compte payant n'est nécessaire pour créer le projet; les quotas gratuits et limites de Cloudflare/Cloudinary/Resend restent soumis à leurs conditions.

## Utilisation

Une fois publiée sur HTTPS, ouvrez l'adresse dans Chrome. L'interface web s'adapte à l'écran du téléphone. Pour les fonctions terminal, FFmpeg ou capture navigateur, configurez le runner séparément selon `runner/README.md`; le simple fait d'installer Termux sur le téléphone ne le connecte pas automatiquement au Worker.


## Installer le connecteur Runner directement dans Termux

Dans **Outils et intégrations**, téléchargez `ms-agent-studio-runner-termux.zip`. Il contient uniquement le connecteur, jamais le code source de l'application. Le guide intégral, avec toutes les commandes de A à Z, se trouve dans [`GUIDE-TERMUX-A-Z.md`](./GUIDE-TERMUX-A-Z.md) et dans `runner/README-TERMUX-FR.md`.

Commandes principales après le téléchargement du ZIP dans le dossier Téléchargements Android :

```bash
pkg update -y && pkg upgrade -y
pkg install nodejs python ffmpeg cloudflared termux-services openssl-tool curl unzip -y
termux-setup-storage
unzip -o ~/storage/downloads/ms-agent-studio-runner-termux.zip -d ~/
cd ~/MS-AGENT-STUDIO-RUNNER
chmod +x *.sh
bash install-termux.sh
bash connect-termux.sh
```

Puis collez l'URL HTTPS et le jeton dans **Outils et intégrations → Environnements d'exécution**. Le Runner et le tunnel sont supervisés avec Runit. Android peut toutefois tuer Termux en arrière-plan. Cette variante native n'est pas isolée par Docker : utilisez-la uniquement sur votre propre téléphone et avec des agents de confiance.
