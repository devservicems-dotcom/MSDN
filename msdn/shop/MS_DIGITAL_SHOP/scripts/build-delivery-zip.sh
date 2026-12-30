#!/usr/bin/env bash
# Reconstruit l'archive de livraison dans l'arborescence d'origine :
#   msdn/shop/MS_DIGITAL_SHOP        (boutique = racine de ce dépôt)
#   msdn/security/msdn-project       (workers/ : member, founder, founder-mcp, msdn-ai-manager)
#   msdn/*.md                        (rapports et guides)
# Aucun secret, aucun node_modules, aucun dossier de build.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${1:-/tmp/MSDN-REFONTE.zip}"
STAGE="$(mktemp -d)"
mkdir -p "$STAGE/msdn/shop/MS_DIGITAL_SHOP" "$STAGE/msdn/security/msdn-project"
EXCLUDES=(--exclude node_modules --exclude .git --exclude .output --exclude dist --exclude .wrangler --exclude .oj-cache
  --exclude .tanstack --exclude .nitro --exclude '.env' --exclude '.env.local' --exclude '.env.production' --exclude '.dev.vars' --exclude '*.tsbuildinfo' --exclude '*.log' --exclude '.jj')
rsync -a "${EXCLUDES[@]}" --exclude workers --exclude docs/archive --exclude docs/rapports --exclude .lovable --exclude .oj-cache "$ROOT/" "$STAGE/msdn/shop/MS_DIGITAL_SHOP/"
rsync -a "${EXCLUDES[@]}" "$ROOT/workers/" "$STAGE/msdn/security/msdn-project/"
cp "$ROOT"/docs/rapports/* "$STAGE/msdn/" 2>/dev/null || true
cp "$ROOT"/docs/archive/* "$STAGE/msdn/" 2>/dev/null || true
rm -f "$OUT"
(cd "$STAGE" && zip -qr "$OUT" msdn)
rm -rf "$STAGE"
echo "$OUT"
