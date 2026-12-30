#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
cd "${PROJECT_DIR}"

if ! command -v bun >/dev/null 2>&1; then
  echo "ERREUR : Bun n'est pas installé. Installe Bun puis relance ce script." >&2
  exit 1
fi

echo "==> Installation reproductible des dépendances"
bun install --frozen-lockfile

echo "==> Compilation de MSDN AI GROWTH"
bun run build

echo "==> Vérification de la sortie de compilation"
if [[ ! -d .output ]]; then
  echo "ERREUR : le build n'a pas créé .output. Déploiement annulé." >&2
  exit 1
fi
if [[ ! -f .output/server/index.mjs && ! -f .output/server/index.js ]]; then
  echo "ERREUR : entrée serveur Nitro introuvable dans .output/server. Déploiement annulé." >&2
  find .output -maxdepth 3 -type f | head -40 || true
  exit 1
fi

echo "==> Application des migrations D1 sans effacer les données existantes"
npx wrangler d1 migrations apply msdn-growth-engine --remote

echo "==> Déploiement du Worker msdn-ai-growth"
npx wrangler deploy --keep-vars

echo "==> Terminé. Ouvre le Worker, reconnecte-toi et teste chaque rubrique."
