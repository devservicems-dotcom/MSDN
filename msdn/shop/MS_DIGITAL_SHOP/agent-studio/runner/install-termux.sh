#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail

if [ -z "${PREFIX:-}" ] || [ ! -d "$PREFIX" ]; then
  echo "Ce script doit être exécuté dans Termux Android."
  exit 1
fi
SOURCE_DIR="$(cd "$(dirname "$0")" && pwd)"
INSTALL_DIR="$HOME/MS-AGENT-STUDIO-RUNNER"
CONFIG_DIR="$HOME/.config/ms-agent-studio-runner"
SERVICE_ROOT="$PREFIX/var/service"
LOG_ROOT="$HOME/.local/share/ms-agent-studio-runner"

echo "=== Installation MS AGENT STUDIO Runner / Termux ==="
pkg update -y
pkg install nodejs python ffmpeg cloudflared termux-services openssl-tool curl unzip -y

mkdir -p "$INSTALL_DIR/work" "$CONFIG_DIR" "$LOG_ROOT/runner" "$LOG_ROOT/tunnel"
for FILE in server.mjs connect-termux.sh stop-termux.sh status-termux.sh README-TERMUX-FR.md; do
  if [ -f "$SOURCE_DIR/$FILE" ] && [ "$SOURCE_DIR/$FILE" != "$INSTALL_DIR/$FILE" ]; then
    cp "$SOURCE_DIR/$FILE" "$INSTALL_DIR/$FILE"
  fi
done
chmod 700 "$INSTALL_DIR"
chmod 600 "$INSTALL_DIR/server.mjs"

if [ ! -s "$CONFIG_DIR/runner.env" ]; then
  TOKEN="$(openssl rand -hex 32)"
  printf 'RUNNER_TOKEN=%s\n' "$TOKEN" > "$CONFIG_DIR/runner.env"
  chmod 600 "$CONFIG_DIR/runner.env"
else
  . "$CONFIG_DIR/runner.env"
  TOKEN="${RUNNER_TOKEN:-}"
  if [ "${#TOKEN}" -lt 24 ]; then
    echo "Jeton existant invalide. Arrêtez les services et déplacez runner.env avant de réinstaller."
    exit 1
  fi
fi

mkdir -p "$SERVICE_ROOT/ms-agent-runner/log" "$SERVICE_ROOT/ms-agent-tunnel/log"

cat > "$SERVICE_ROOT/ms-agent-runner/run" <<EOF
#!/data/data/com.termux/files/usr/bin/sh
. "$CONFIG_DIR/runner.env"
export RUNNER_TOKEN
export PORT=8787
export RUNNER_HOST=127.0.0.1
export RUNNER_ROOT="$INSTALL_DIR/work"
cd "$INSTALL_DIR"
exec node "$INSTALL_DIR/server.mjs"
EOF

cat > "$SERVICE_ROOT/ms-agent-runner/log/run" <<EOF
#!/data/data/com.termux/files/usr/bin/sh
mkdir -p "$LOG_ROOT/runner"
exec svlogd -tt "$LOG_ROOT/runner"
EOF

cat > "$SERVICE_ROOT/ms-agent-tunnel/run" <<EOF
#!/data/data/com.termux/files/usr/bin/sh
until curl -fsS -H "Authorization: Bearer \$(sed -n 's/^RUNNER_TOKEN=//p' "$CONFIG_DIR/runner.env")" http://127.0.0.1:8787/health >/dev/null 2>&1; do
  sleep 2
done
exec cloudflared tunnel --no-autoupdate --url http://127.0.0.1:8787 2>&1
EOF

cat > "$SERVICE_ROOT/ms-agent-tunnel/log/run" <<EOF
#!/data/data/com.termux/files/usr/bin/sh
mkdir -p "$LOG_ROOT/tunnel"
exec svlogd -tt "$LOG_ROOT/tunnel"
EOF

chmod 700 "$SERVICE_ROOT/ms-agent-runner/run" "$SERVICE_ROOT/ms-agent-runner/log/run" \
  "$SERVICE_ROOT/ms-agent-tunnel/run" "$SERVICE_ROOT/ms-agent-tunnel/log/run"

# Démarre le superviseur Runit installé par termux-services.
if [ -f "$PREFIX/etc/profile.d/start-services.sh" ]; then
  . "$PREFIX/etc/profile.d/start-services.sh"
fi
sleep 2
sv up "$SERVICE_ROOT/ms-agent-runner" || true
sv up "$SERVICE_ROOT/ms-agent-tunnel" || true

echo
echo "Installation terminée."
echo "Répertoire du Runner : $INSTALL_DIR"
echo "Répertoire de travail : $INSTALL_DIR/work"
echo "Configuration secrète : $CONFIG_DIR/runner.env"
echo "Lancez maintenant : bash $INSTALL_DIR/connect-termux.sh"
echo "Ne publiez jamais le jeton Runner."
