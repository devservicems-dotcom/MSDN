# Runner MS AGENT STUDIO

Service HTTP séparé pour fournir aux agents un terminal Linux, des fichiers de travail, FFmpeg et un navigateur headless. Le Runner doit être hébergé dans Docker sur une machine Linux, Windows/WSL ou macOS.

**Guide complet :** [`../docs/CONNECTER-TERMUX-ET-TERMINAL.md`](../docs/CONNECTER-TERMUX-ET-TERMINAL.md) — installation Docker Compose, tunnel HTTPS Cloudflare, connexion depuis Termux/SSH, configuration dans MS AGENT STUDIO, dépannage et sécurité.

## Démarrage rapide

```bash
cp .env.example .env
python3 -c "import secrets; print(secrets.token_hex(32))"
# Copier le jeton généré dans .env après RUNNER_TOKEN=
docker compose up -d --build
docker compose ps
```

Dans un deuxième terminal, sur la même machine :

```bash
cloudflared tunnel --url http://127.0.0.1:8787
```

Garder le tunnel actif, puis ajouter son URL HTTPS et le jeton `RUNNER_TOKEN` dans **Outils et intégrations → Environnements d'exécution**.

## Sécurité

- Ne lancez pas `server.mjs` directement sur un appareil qui contient des données personnelles et ne l'exposez pas directement à Internet.
- Le conteneur fournit une isolation limitée (utilisateur non-root, capacités supprimées, limites CPU/mémoire/processus). Plusieurs workspaces partagent toutefois le même utilisateur système.
- Le jeton donne accès au Runner : ne le publiez jamais.
- Termux seul n'est pas un hôte Docker isolé pris en charge par cette archive. Utilisez-le pour piloter un serveur distant par SSH ou pour lancer Cloudflare Tunnel au travers d'un transfert SSH.


## Installation Android native
Voir [`README-TERMUX-FR.md`](./README-TERMUX-FR.md) pour les commandes complètes A à Z. Le ZIP Runner Android est également servi séparément depuis `public/downloads/ms-agent-studio-runner-termux.zip`. La variante native Termux est réservée à un téléphone personnel : elle n'est pas isolée comme un conteneur Docker.
