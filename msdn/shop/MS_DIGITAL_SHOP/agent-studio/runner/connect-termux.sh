#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail

CONFIG_DIR="$HOME/.config/ms-agent-studio-runner"
LOG_ROOT="$HOME/.local/share/ms-agent-studio-runner"
SERVICE_ROOT="$PREFIX/var/service"
[ -s "$CONFIG_DIR/runner.env" ] || { echo "Runner non installé. Lancez install-termux.sh."; exit 1; }
. "$CONFIG_DIR/runner.env"
[ "${#RUNNER_TOKEN}" -ge 24 ] || { echo "Jeton invalide."; exit 1; }

[ -f "$PREFIX/etc/profile.d/start-services.sh" ] && . "$PREFIX/etc/profile.d/start-services.sh" || true
# Répare les anciennes installations : cloudflared écrit sur la sortie d'erreur,
# qu'il faut rediriger vers le journal pour que l'adresse HTTPS y apparaisse.
TUNNEL_RUN="$SERVICE_ROOT/ms-agent-tunnel/run"
if [ -f "$TUNNEL_RUN" ] && grep -q '^exec cloudflared' "$TUNNEL_RUN" && ! grep -q '2>&1$' "$TUNNEL_RUN"; then
  sed -i 's#^exec cloudflared \(.*\)$#exec cloudflared \1 2>\&1#' "$TUNNEL_RUN"
  sv restart "$SERVICE_ROOT/ms-agent-tunnel" || true
fi

sv up "$SERVICE_ROOT/ms-agent-runner" || true
sv up "$SERVICE_ROOT/ms-agent-tunnel" || true

echo "Vérification du Runner local..."
READY=0
for i in $(seq 1 30); do
  if curl -fsS -H "Authorization: Bearer $RUNNER_TOKEN" http://127.0.0.1:8787/health >/dev/null 2>&1; then
    READY=1
    break
  fi
  sleep 1
done
if [ "$READY" -ne 1 ]; then
  echo "Runner indisponible. Journal : $LOG_ROOT/runner/current"
  exit 1
fi

echo "Recherche de l'adresse HTTPS Cloudflare..."
URL=""
for i in $(seq 1 60); do
  if [ -f "$LOG_ROOT/tunnel/current" ]; then
    URL="$(grep -Eo 'https://[a-zA-Z0-9-]+\.trycloudflare\.com' "$LOG_ROOT/tunnel/current" | tail -1 || true)"
  fi
  if [ -n "$URL" ]; then break; fi
  sleep 1
done

if [ -z "$URL" ]; then
  echo "URL temporaire non détectée."
  echo "Consultez : tail -n 80 $LOG_ROOT/tunnel/current"
  echo "Puis relancez cette commande."
  exit 1
fi

echo
echo "=============================================="
echo " MS AGENT STUDIO RUNNER — PRÊT"
echo "=============================================="
echo "Adresse HTTPS : $URL"
echo "Jeton Runner  : $RUNNER_TOKEN"
echo
echo "Dans MS AGENT STUDIO :"
echo "Outils et intégrations > Environnements d'exécution > Ajouter"
echo "Nom: Mon Android"
echo "Adresse: collez l'URL HTTPS"
echo "Jeton: collez le jeton ci-dessus"
echo "Enregistrez puis cliquez sur Tester."
echo
echo "État Runner : $SERVICE_ROOT/ms-agent-runner"
echo "État Tunnel : $SERVICE_ROOT/ms-agent-tunnel"
echo "Les services tournent en arrière-plan tant que Android ne tue pas Termux."
echo "=============================================="
