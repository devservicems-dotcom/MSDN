#!/usr/bin/env bash
# Lance le terminal (Runner) SANS Docker : Termux (Android) ou Linux. Un seul fichier à exécuter :  bash start-sans-docker.sh
# ATTENTION : sans Docker, les commandes de l'agent s'exécutent avec vos droits, sur CET appareil. Utilisez un appareil sans données sensibles.
set -e
cd "$(dirname "$0")"
echo "== MS AGENT STUDIO · terminal sans Docker =="

if command -v pkg >/dev/null 2>&1; then
  echo "Termux détecté : installation des outils (une seule fois)…"
  pkg install -y nodejs ffmpeg python git curl cloudflared >/dev/null 2>&1 || pkg install -y nodejs ffmpeg python git curl
elif ! command -v node >/dev/null 2>&1; then
  echo "Node.js est requis (https://nodejs.org). Installez-le puis relancez."; exit 1
fi

# Navigation interactive (Linux avec Chromium installé uniquement ; indisponible sous Termux)
if ! command -v pkg >/dev/null 2>&1 && [ ! -d node_modules/playwright-core ] && command -v npm >/dev/null 2>&1; then npm install --no-audit --no-fund playwright-core >/dev/null 2>&1 || true; fi

[ -f .token ] || node -e "console.log(require('crypto').randomBytes(32).toString('hex'))" > .token
export RUNNER_TOKEN="$(cat .token)"
export RUNNER_ROOT="${RUNNER_ROOT:-$PWD/work}"
export RUNNER_HOST=127.0.0.1
export PORT="${PORT:-8787}"
mkdir -p "$RUNNER_ROOT"

node server.mjs &
RUNNER_PID=$!
trap 'kill $RUNNER_PID 2>/dev/null' EXIT INT TERM
sleep 2
curl -s -H "authorization: Bearer $RUNNER_TOKEN" "http://127.0.0.1:$PORT/health" || { echo "Le terminal n'a pas démarré."; exit 1; }
echo
echo "Jeton à coller dans MS AGENT STUDIO (Outils et intégrations → Environnements d'exécution) :"
echo "$RUNNER_TOKEN"
echo

if command -v cloudflared >/dev/null 2>&1; then
  echo "Tunnel HTTPS : copiez l'adresse https://….trycloudflare.com affichée ci-dessous. Laissez cette fenêtre ouverte."
  cloudflared tunnel --url "http://127.0.0.1:$PORT"
else
  echo "cloudflared absent : installez-le (Termux : pkg install cloudflared) pour obtenir l'adresse https. Le terminal reste actif."
  wait $RUNNER_PID
fi
