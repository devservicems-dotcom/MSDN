#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
command -v node >/dev/null || { echo "Node.js est requis."; exit 1; }
command -v npm >/dev/null || { echo "npm est requis."; exit 1; }
[ -f wrangler.jsonc ] || { echo "wrangler.jsonc introuvable."; exit 1; }
[ -f package-lock.json ] && npm ci || npm install
npm run build
npx wrangler d1 migrations apply ms-agent-studio-db --remote
npx wrangler deploy
