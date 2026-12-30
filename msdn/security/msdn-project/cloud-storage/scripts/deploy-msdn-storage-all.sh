#!/data/data/com.termux/files/usr/bin/bash
# Déploie l'API centrale, provisionne les secrets, puis déploie les deux apps
# dont les sources contiennent les adaptateurs complets dans cette archive.
# Les applications sans code source disponible ne sont PAS redéployées.
set -euo pipefail
set +x

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PROJECT="$(cd "$ROOT/../project/msdn_work" && pwd)"
STORAGE_CONFIG="$ROOT/storage/wrangler.toml"
FOUNDER_DIR="$PROJECT/security/msdn-project/founder"
AGENT_DIR="$PROJECT/shop/MS_DIGITAL_SHOP/agent-studio"

command -v node >/dev/null 2>&1 || { echo "Node.js manquant. Installe nodejs-lts dans Termux." >&2; exit 1; }
command -v npm >/dev/null 2>&1 || { echo "npm manquant." >&2; exit 1; }

wrangler() { npx --yes wrangler "$@"; }

[ -f "$STORAGE_CONFIG" ] || { echo "Configuration centrale absente: $STORAGE_CONFIG" >&2; exit 1; }
[ -f "$FOUNDER_DIR/wrangler.toml" ] || { echo "Sources Founder absentes du paquet." >&2; exit 1; }
[ -f "$AGENT_DIR/wrangler.jsonc" ] || { echo "Sources Agent Studio absentes du paquet." >&2; exit 1; }

echo "[1/7] Vérification de la session Cloudflare…"
wrangler whoami --config "$STORAGE_CONFIG"

echo "[2/7] Déploiement de l'API centrale msdn-storage-api…"
wrangler deploy --config "$STORAGE_CONFIG"

echo "[3/7] Provisionnement des jetons individuels (valeurs non affichées)…"
bash "$ROOT/scripts/provision-storage-clients.sh" --all

echo "[4/7] Installation des dépendances Founder si nécessaire…"
if [ ! -d "$FOUNDER_DIR/node_modules" ]; then (cd "$FOUNDER_DIR" && npm ci --no-audit --no-fund); fi

echo "[5/7] Compilation et déploiement Founder / MSDN CLOUD STORAGE MANAGER…"
(cd "$FOUNDER_DIR" && npm run build && npx wrangler deploy --config wrangler.toml)

echo "[6/7] Installation des dépendances Agent Studio si nécessaire…"
if [ ! -d "$AGENT_DIR/node_modules" ]; then (cd "$AGENT_DIR" && npm install --no-audit --no-fund --package-lock=false); fi

echo "[7/7] Migration vérifiée, compilation et déploiement Agent Studio…"
(cd "$AGENT_DIR" && npx wrangler d1 migrations apply ms-agent-studio-db --remote --config wrangler.jsonc && npm run build && npx wrangler deploy --config wrangler.jsonc)

echo "Déploiements terminés pour l'API centrale, Founder et Agent Studio."
echo "Seul Agent Studio utilise l'adaptateur de fichiers livré. Founder héberge le panneau de contrôle; il n'est pas enregistré comme client de fichiers." 
echo "Les autres applications sont auditées et leurs URLs de service sont préparées, mais leurs adaptateurs fournisseur restent à intégrer avant provisionnement."
