# Connecter MS AGENT STUDIO à Termux ou à un terminal quelconque

Ce guide explique comment ajouter un environnement d'exécution externe à MS AGENT STUDIO. Le site Cloudflare (Worker) et le Runner sont deux services différents : le Worker héberge l'application web/API; le Runner exécute les commandes dans un conteneur Linux séparé.

## Choisir où exécuter le Runner

| Environnement                      | Usage recommandé                                           | Remarque                                                                                                                            |
| ---------------------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Linux avec Docker (serveur/VPS/PC) | **Recommandé**                                             | Héberge le Runner isolé; Docker doit rester actif.                                                                                  |
| Windows avec Docker Desktop + WSL2 | Oui                                                        | Exécuter les commandes Docker dans PowerShell ou le terminal WSL.                                                                   |
| macOS avec Docker Desktop          | Oui                                                        | Même procédure Docker Compose.                                                                                                      |
| Termux sur Android                 | Comme terminal de pilotage ou client SSH/Cloudflare Tunnel | Termux seul n'offre pas l'isolation Docker attendue. Ne pas exposer directement un Runner exécutant des commandes sur le téléphone. |

Un tunnel Cloudflare ne fournit pas de serveur de calcul. Il publie de manière sécurisée une adresse vers un Runner déjà hébergé. Un PC/serveur doit rester allumé et connecté. Un VPS peut être payant; les offres gratuites et leurs limites dépendent du fournisseur.

## A. Installation sur Linux, macOS ou Windows/WSL

Prérequis : Docker avec le plugin Docker Compose, et `cloudflared` pour le tunnel HTTPS.

1. Décompresser le ZIP du projet.
2. Ouvrir un terminal dans le dossier `runner/`.
3. Créer le fichier de configuration :

```bash
cp .env.example .env
```

4. Générer un jeton long :

```bash
python3 -c "import secrets; print(secrets.token_hex(32))"
```

Copier le résultat dans `.env` après `RUNNER_TOKEN=`. Ne pas envoyer ce jeton dans un chat, ne pas l'ajouter à Git et ne pas le mettre dans le code de l'application. Le fichier `.env` est ignoré par Git.

5. Construire et démarrer le Runner :

```bash
docker compose up -d --build
```

6. Vérifier son état :

```bash
docker compose ps
docker compose logs --tail=50 runner
```

7. Tester localement (Linux/macOS/WSL) :

```bash
set -a
. ./.env
set +a
curl -fsS -H "Authorization: Bearer $RUNNER_TOKEN" http://127.0.0.1:8787/health
```

Une réponse JSON avec `ok: true` indique que le service répond. Le point `/health` est lui aussi protégé par le jeton.

### Windows PowerShell

Depuis le dossier `runner/`, copier `.env.example` vers `.env`, puis générer un jeton :

```powershell
Copy-Item .env.example .env
$token = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLower()
Write-Output $token
```

Ouvrir `.env` avec un éditeur de texte et remplacer la valeur de `RUNNER_TOKEN`. Puis lancer :

```powershell
docker compose up -d --build
docker compose ps
docker compose logs --tail=50 runner
```

## B. Publier le Runner en HTTPS avec Cloudflare Tunnel

Sur la même machine qui héberge Docker, ouvrir un deuxième terminal et lancer :

```bash
cloudflared tunnel --url http://127.0.0.1:8787
```

Cloudflare affiche une URL temporaire de la forme `https://....trycloudflare.com`. Garder ce terminal ouvert. Cette URL temporaire peut changer après redémarrage; pour une adresse stable, créer un tunnel nommé dans le tableau de bord Cloudflare et suivre la documentation officielle Cloudflare Tunnel.

Ne pas publier le port `8787` directement sur Internet. Dans `compose.yaml`, il est volontairement lié à `127.0.0.1` : seul le tunnel local peut y accéder.

## C. Utiliser le Runner natif dans Termux (téléphone personnel)

Une variante Android native est maintenant fournie dans le paquet séparé `ms-agent-studio-runner-termux.zip`. Le guide complet est dans [`GUIDE-TERMUX-A-Z.md`](./GUIDE-TERMUX-A-Z.md).

Après avoir téléchargé le ZIP dans Téléchargements :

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

Le script crée un jeton, installe les services Runit, démarre le Runner local sur `127.0.0.1:8787` et crée un tunnel HTTPS Cloudflare. Dans MS AGENT STUDIO, allez dans **Outils et intégrations → Environnements d'exécution**, puis collez l'URL HTTPS et le jeton affichés.

### Services en arrière-plan

```bash
bash ~/MS-AGENT-STUDIO-RUNNER/status-termux.sh
bash ~/MS-AGENT-STUDIO-RUNNER/stop-termux.sh
source $PREFIX/etc/profile.d/start-services.sh
bash ~/MS-AGENT-STUDIO-RUNNER/connect-termux.sh
```

Réglez Termux sur « Sans restriction » dans les paramètres de batterie Android. Runit supervise les services mais Android peut encore tuer Termux. Pour lancer après redémarrage, le guide A à Z explique l'installation facultative de Termux:Boot. L'URL Quick Tunnel peut changer au redémarrage.

### Limite de sécurité majeure

La variante native Termux **n'est pas isolée par Docker**. Les commandes de l'agent s'exécutent avec les droits du processus Termux et peuvent accéder aux fichiers accessibles à Termux. Utilisez-la uniquement sur votre propre téléphone et avec des agents de confiance. Pour un service public ou multi-utilisateur, préférez la variante Docker sur un serveur isolé par utilisateur.

## D. Ajouter le Runner dans MS AGENT STUDIO

1. Ouvrir le site MS AGENT STUDIO en HTTPS et se connecter.
2. Aller dans **Outils et intégrations → Environnements d'exécution → Ajouter**.
3. Dans l'URL, coller l'adresse HTTPS fournie par `cloudflared` (sans ajouter `/health`).
4. Dans le jeton, coller la valeur de `RUNNER_TOKEN` du fichier `.env`.
5. Cliquer sur **Tester** et enregistrer si le test réussit.
6. Ouvrir la configuration de l'agent et sélectionner cet environnement d'exécution.

Ne jamais coller le jeton dans un prompt de conversation ou dans un document public. Si le jeton est divulgué, le remplacer dans `.env`, puis recréer le conteneur (`docker compose down` puis `docker compose up -d --build`) et mettre à jour le jeton dans MS AGENT STUDIO.

## E. Vérifier les capacités

La réponse du test peut indiquer les capacités présentes :

- `exec` : exécution de commandes;
- `node` et `python` : versions disponibles dans l'image;
- `ffmpeg` : disponible dans l'image Docker;
- `browser` : capture Chromium headless si Chromium démarre correctement.

Le navigateur fourni est un navigateur headless destiné aux captures; ce n'est pas un navigateur interactif complet pilotable comme Chrome sur le téléphone.

## F. Commandes de gestion

Depuis le dossier `runner/` sur la machine Docker :

```bash
docker compose logs -f runner       # suivre les journaux
docker compose restart runner      # redémarrer

docker compose stop                # arrêter sans supprimer les données
docker compose start               # redémarrer

docker compose down                # supprimer le conteneur, garder le volume
```

Le volume Docker `runner-work` conserve les espaces de travail lors d'une recréation du conteneur. Pour supprimer définitivement les données, supprimer explicitement le volume après avoir vérifié son contenu :

```bash
docker volume rm runner_runner-work
```

Le nom exact du volume peut être préfixé par le nom du dossier Compose; `docker volume ls` permet de le vérifier. Cette suppression est irréversible.

## Dépannage

- **401 / jeton invalide** : vérifier que le jeton enregistré dans l'application est exactement celui du `.env`; aucun espace ajouté.
- **URL refusée** : utiliser l'URL HTTPS `trycloudflare.com` ou un domaine HTTPS configuré, pas `localhost`, `127.0.0.1` ou une adresse HTTP dans l'application.
- **Tunnel inaccessible** : vérifier que le conteneur est actif (`docker compose ps`), que le port local répond, et que `cloudflared` reste ouvert.
- **Runner arrêté après fermeture du terminal** : Docker doit fonctionner comme service; le tunnel doit aussi rester actif ou être configuré comme service permanent.
- **FFmpeg/navigateur absent** : vérifier les capacités renvoyées par `/health` et les journaux Docker. Le Dockerfile inclut FFmpeg et Chromium, mais la disponibilité réelle dépend de la construction et du démarrage.

## Sécurité et limites

- Le Runner exécute des commandes demandées par les agents. Le jeton donne accès à l'API du Runner : gardez-le secret et révoquez-le en cas de fuite.
- Le conteneur utilise un utilisateur non-root, abandonne les capacités Linux et applique des limites CPU, mémoire et processus. Cela réduit les risques sans constituer une garantie d'isolation parfaite contre toutes les attaques.
- Un seul conteneur peut héberger plusieurs espaces de travail. Ceux-ci sont séparés par répertoire, mais partagent le même utilisateur système dans le conteneur. Pour des utilisateurs mutuellement non fiables, déployer un conteneur/Runner distinct par utilisateur ou par groupe de confiance.
- Les commandes ont un accès réseau sortant. N'utilisez pas ce Runner pour exécuter des projets ou des scripts non fiables sans contrôles supplémentaires.
- Cloudflare Tunnel chiffre le transport et évite d'ouvrir directement le port du Runner; il ne remplace ni Docker, ni le jeton, ni les limites de sécurité.
- Le Runner est un service distinct de l'application Cloudflare. Déployer uniquement le Worker MS AGENT STUDIO ne crée pas automatiquement un Runner.
