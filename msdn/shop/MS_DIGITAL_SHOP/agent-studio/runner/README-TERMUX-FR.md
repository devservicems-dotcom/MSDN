# MS AGENT STUDIO Runner Android — Guide Termux complet (A à Z)

Ce paquet installe uniquement le **connecteur Runner**. Il ne contient pas le code source de l'application web MS AGENT STUDIO.

> Sécurité : la version native Termux exécute les commandes avec les droits du processus Termux. Elle n'est pas isolée par Docker. Réservez-la à votre propre téléphone et à vos agents de confiance. Pour un service public ou multi-utilisateur, utilisez un Runner Docker isolé sur un serveur.

## A. Préparer Termux

1. Installez Termux depuis la même source officielle que celle utilisée pour ses modules complémentaires.
2. Ouvrez Termux et laissez-le terminer son initialisation.
3. Connectez le téléphone à Internet.
4. Si le ZIP est dans le dossier partagé Téléchargements, autorisez l'accès au stockage à l'étape C.

## B. Mettre à jour les paquets

```bash
pkg update -y && pkg upgrade -y
```

## C. Autoriser l'accès au dossier Téléchargements (facultatif)

Cette commande n'est utile que si vous devez lire le ZIP depuis le dossier Download partagé :

```bash
termux-setup-storage
```

Acceptez la demande Android. Termux crée ensuite le raccourci `~/storage/downloads`.

## D. Installer tous les outils requis

```bash
pkg install nodejs python ffmpeg cloudflared termux-services openssl-tool curl unzip -y
```

Vérifiez les versions et chemins :

```bash
node --version
npm --version
python --version
ffmpeg -version
cloudflared --version
which node
which cloudflared
which sv
```

## E. Télécharger le connecteur

Dans MS AGENT STUDIO :
1. Ouvrez **Outils et intégrations**.
2. Dans la zone Android, téléchargez `ms-agent-studio-runner-termux.zip`.
3. Le navigateur place généralement le fichier dans `Téléchargements`.

## F. Décompresser le ZIP dans le dossier personnel Termux

Si le fichier est bien dans `Téléchargements` et porte le nom indiqué :

```bash
unzip -o ~/storage/downloads/ms-agent-studio-runner-termux.zip -d ~/
```

Le dossier attendu est :

```text
~/MS-AGENT-STUDIO-RUNNER/
```

Vérifiez son contenu :

```bash
ls -la ~/MS-AGENT-STUDIO-RUNNER
```

Il doit contenir `server.mjs`, `install-termux.sh`, `connect-termux.sh`, `stop-termux.sh`, `status-termux.sh` et `README-TERMUX-FR.md`.

Si le navigateur a donné un autre nom au fichier, remplacez son nom dans la commande `unzip`.

## G. Entrer dans le dossier du Runner

```bash
cd ~/MS-AGENT-STUDIO-RUNNER
```

Puis :

```bash
chmod +x *.sh
```

## H. Installer le Runner et les services

```bash
bash install-termux.sh
```

Ce script :
- installe ou vérifie Node.js, Python, FFmpeg, Cloudflared et Termux Services ;
- copie le serveur dans `~/MS-AGENT-STUDIO-RUNNER` ;
- génère un jeton aléatoire privé de 64 caractères hexadécimaux ;
- enregistre le jeton dans `~/.config/ms-agent-studio-runner/runner.env` ;
- crée les services Runit du Runner et du tunnel ;
- lie le Runner à `127.0.0.1:8787` afin que le port ne soit pas directement exposé sur le réseau local.

## I. Démarrer et obtenir l'URL HTTPS

```bash
bash connect-termux.sh
```

Le script vérifie le Runner, démarre le tunnel Cloudflare et affiche :
- l'adresse HTTPS temporaire ;
- le jeton Runner.

Gardez ces informations privées. Le jeton donne accès à l'API du Runner.

## J. Connecter le téléphone dans MS AGENT STUDIO

Dans l'application web :
1. Ouvrez **Outils et intégrations → Environnements d'exécution**.
2. Cliquez sur **Ajouter**.
3. Nom : `Mon Android` (ou un nom de votre choix).
4. Adresse : collez l'URL HTTPS affichée par Termux.
5. Jeton : collez la valeur affichée par Termux.
6. Enregistrez et cliquez sur **Tester**.

Ne mettez pas `/health` à la fin de l'URL. Saisissez seulement l'adresse `https://....trycloudflare.com`.

## K. Vérifier l'état à tout moment

```bash
bash ~/MS-AGENT-STUDIO-RUNNER/status-termux.sh
```

La commande affiche le statut des services, l'URL temporaire connue et la réponse de santé locale.

## L. Lire les journaux du Runner

```bash
tail -n 80 ~/.local/share/ms-agent-studio-runner/runner/current
```

Suivre le journal en direct :

```bash
tail -f ~/.local/share/ms-agent-studio-runner/runner/current
```

## M. Lire les journaux du tunnel Cloudflare

```bash
tail -n 80 ~/.local/share/ms-agent-studio-runner/tunnel/current
```

Suivre le tunnel en direct :

```bash
tail -f ~/.local/share/ms-agent-studio-runner/tunnel/current
```

## N. Tester le Runner localement

Cette commande lit le jeton local et interroge le point de santé :

```bash
TOKEN="$(sed -n 's/^RUNNER_TOKEN=//p' ~/.config/ms-agent-studio-runner/runner.env)"
curl -fsS -H "Authorization: Bearer $TOKEN" http://127.0.0.1:8787/health
```

Une réponse JSON contenant `"ok":true` signifie que le serveur répond.

## O. Relancer après une interruption

```bash
source $PREFIX/etc/profile.d/start-services.sh
bash ~/MS-AGENT-STUDIO-RUNNER/connect-termux.sh
```

Si l'URL a changé, remplacez l'ancienne URL dans **Outils et intégrations → Environnements d'exécution** et retestez.

## P. Arrêter proprement le Runner et le tunnel

```bash
bash ~/MS-AGENT-STUDIO-RUNNER/stop-termux.sh
```

Les fichiers de travail et le jeton sont conservés. Cette commande arrête seulement les deux services.

## Q. Redémarrer les services

```bash
source $PREFIX/etc/profile.d/start-services.sh
sv up "$PREFIX/var/service/ms-agent-runner"
sv up "$PREFIX/var/service/ms-agent-tunnel"
bash ~/MS-AGENT-STUDIO-RUNNER/connect-termux.sh
```

## R. Activer l'exécution en arrière-plan

Dans les paramètres Android :
1. Applications → Termux → Batterie.
2. Sélectionnez **Sans restriction** ou désactivez l'optimisation batterie pour Termux.
3. Autorisez les notifications de Termux si Android les propose.
4. Ne choisissez pas **Forcer l'arrêt**.
5. Évitez les nettoyeurs automatiques qui ferment les applications en arrière-plan.

Runit surveille le Runner et le tunnel. Toutefois, Android peut toujours tuer Termux. Il n'existe donc pas de garantie de disponibilité 24 h/24 sur un téléphone.

## S. Démarrage après redémarrage du téléphone (optionnel)

1. Installez **Termux:Boot** depuis la même source que Termux.
2. Ouvrez Termux:Boot une première fois.
3. Dans Termux, exécutez :

```bash
mkdir -p ~/.termux/boot
cat > ~/.termux/boot/start-ms-agent-studio <<'EOF'
#!/data/data/com.termux/files/usr/bin/sh
. $PREFIX/etc/profile.d/start-services.sh
sleep 5
sv up $PREFIX/var/service/ms-agent-runner
sv up $PREFIX/var/service/ms-agent-tunnel
EOF
chmod 700 ~/.termux/boot/start-ms-agent-studio
```

Le démarrage automatique dépend des restrictions du téléphone et de Termux:Boot. Vérifiez le statut avec `status-termux.sh`.

## T. Où se trouvent les fichiers ?

- Serveur : `~/MS-AGENT-STUDIO-RUNNER/server.mjs`
- Projets et fichiers de travail : `~/MS-AGENT-STUDIO-RUNNER/work/`
- Jeton privé : `~/.config/ms-agent-studio-runner/runner.env`
- Journaux Runner : `~/.local/share/ms-agent-studio-runner/runner/`
- Journaux Tunnel : `~/.local/share/ms-agent-studio-runner/tunnel/`
- Services Runit : `$PREFIX/var/service/ms-agent-runner` et `$PREFIX/var/service/ms-agent-tunnel`

## U. Mettre à jour le Runner

Téléchargez le nouveau ZIP Runner, extrayez-le dans un dossier temporaire, puis copiez les fichiers du connecteur dans le dossier installé. Exemple :

```bash
bash ~/MS-AGENT-STUDIO-RUNNER/stop-termux.sh
mkdir -p ~/runner-update
unzip -o ~/storage/downloads/ms-agent-studio-runner-termux.zip -d ~/runner-update
cp ~/runner-update/MS-AGENT-STUDIO-RUNNER/* ~/MS-AGENT-STUDIO-RUNNER/
chmod +x ~/MS-AGENT-STUDIO-RUNNER/*.sh
bash ~/MS-AGENT-STUDIO-RUNNER/install-termux.sh
bash ~/MS-AGENT-STUDIO-RUNNER/connect-termux.sh
```

Le jeton et les fichiers de travail sont conservés en dehors du ZIP.

## V. Réinitialiser le jeton après une fuite

Arrêtez les services puis sauvegardez le fichier de configuration avant de le retirer :

```bash
bash ~/MS-AGENT-STUDIO-RUNNER/stop-termux.sh
cp ~/.config/ms-agent-studio-runner/runner.env ~/runner-token-backup.txt
rm ~/.config/ms-agent-studio-runner/runner.env
bash ~/MS-AGENT-STUDIO-RUNNER/install-termux.sh
bash ~/MS-AGENT-STUDIO-RUNNER/connect-termux.sh
```

Enregistrez le nouveau jeton dans MS AGENT STUDIO et supprimez ensuite la sauvegarde locale si elle n'est plus utile. Ne partagez jamais cette sauvegarde.

## W. Dépannage des erreurs courantes

**`cloudflared` introuvable**
```bash
pkg install cloudflared -y
cloudflared --version
```

**`sv` ou Runit introuvable**
```bash
pkg install termux-services -y
source $PREFIX/etc/profile.d/start-services.sh
which sv
```

**Runner ne démarre pas**
```bash
sv status "$PREFIX/var/service/ms-agent-runner"
tail -n 100 ~/.local/share/ms-agent-studio-runner/runner/current
```

**Tunnel sans URL (journal vide)**

Si `connect-termux.sh` répond « Adresse HTTPS non détectée » et que le journal du tunnel est vide, le service ne redirigeait pas les messages de `cloudflared` vers le journal. Les versions récentes de `connect-termux.sh` corrigent cela seules : relancez-le simplement. Sinon, appliquez la correction à la main :

```bash
sed -i 's#^exec cloudflared tunnel .*#exec cloudflared tunnel --no-autoupdate --url http://127.0.0.1:8787 2>\&1#' "$PREFIX/var/service/ms-agent-tunnel/run"
sv restart "$PREFIX/var/service/ms-agent-tunnel"
sleep 20
bash ~/MS-AGENT-STUDIO-RUNNER/connect-termux.sh
```

Si `cloudflared` est introuvable, installez-le avec `pkg install cloudflared`. Essayez aussi un autre réseau (Wi-Fi ou données mobiles) : certains opérateurs bloquent les tunnels Cloudflare.

**Tunnel sans URL (autres causes)**
```bash
sv status "$PREFIX/var/service/ms-agent-tunnel"
tail -n 100 ~/.local/share/ms-agent-studio-runner/tunnel/current
```

**HTTP 401**
- Vérifiez que l'URL a été saisie sans `/health`.
- Copiez de nouveau le jeton privé depuis `runner.env`.
- Ne laissez aucun espace au début ou à la fin.

**Connexion Cloudflare coupée**
- Vérifiez Internet.
- Relancez `connect-termux.sh`.
- Si l'URL a changé, remplacez-la dans l'application.

## X. Limites de la version Termux

- Node.js, Python et FFmpeg sont disponibles.
- Le navigateur Chromium headless n'est pas inclus dans cette variante ; la capacité `browser` est désactivée.
- Les processus Runit restent en arrière-plan tant que le processus Termux n'est pas tué par Android.
- L'adresse Quick Tunnel est temporaire et peut changer.
- Ce Runner n'est pas isolé avec Docker et ne doit pas être partagé avec des utilisateurs inconnus.

## Y. Sécurité

Le Runner exécute des commandes à la demande de l'agent. Le jeton protège l'API, mais ne crée pas une frontière de sécurité autour de Termux. Utilisez le Runner uniquement avec vos propres agents et comptes de confiance. Ne partagez pas l'URL et le jeton ensemble. Ne publiez pas le port local 8787 directement sur Internet.

## Z. Fin de configuration

Quand le test dans MS AGENT STUDIO réussit, sélectionnez ce Runner dans la configuration de votre agent. Activez uniquement les outils dont l'agent a besoin et gardez les confirmations pour les actions sensibles.

**MS AGENT STUDIO — Apprendre · Entreprendre · Collaborer.**

## Y. Après la connexion

1. Dans l'application : **Outils et intégrations**, **Environnements d'exécution**, **Ajouter**.
2. Nom : `Mon Android`. Adresse : l'URL `https://....trycloudflare.com` affichée par `connect-termux.sh`. Jeton : celui affiché par le script.
3. Enregistrez, puis cliquez sur **Tester**.
4. Ouvrez un projet, onglet **Terminal**, choisissez ce Runner et essayez `echo bonjour`.
5. L'adresse temporaire change à chaque redémarrage du tunnel : relancez `connect-termux.sh` et mettez la nouvelle adresse dans l'application. Le jeton ne change pas.
6. Lancez `termux-wake-lock` et désactivez l'économie de batterie pour Termux, sinon Android arrête le Runner.
7. Si le jeton a été partagé par erreur, remplacez `RUNNER_TOKEN` dans `~/.config/ms-agent-studio-runner/runner.env` (24 caractères minimum), relancez `connect-termux.sh` et mettez le nouveau jeton dans l'application.
