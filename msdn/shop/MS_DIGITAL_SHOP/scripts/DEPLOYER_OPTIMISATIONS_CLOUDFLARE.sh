#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MEMBER="$ROOT/security/msdn-project/member"
SHOP="$ROOT/shop/MS_DIGITAL_SHOP"

if [[ -z "${CLOUDFLARE_API_TOKEN:-}" ]] && [[ ! -f "$HOME/.config/.wrangler/config/default.toml" ]]; then
  echo "Erreur : connectez Wrangler au compte Cloudflare autorisé ou définissez CLOUDFLARE_API_TOKEN." >&2
  exit 1
fi

printf '\n=== Worker Membres : msdn-membres ===\n'
cd "$MEMBER"
npm ci
npm run build
npx --yes wrangler@4.172.1 deploy --keep-vars

printf '\n=== Boutique : ms-chop ===\n'
cd "$SHOP"
pnpm install --frozen-lockfile
pnpm build
pnpm test
npx --yes wrangler@4.172.1 deploy --keep-vars

printf '\nPublication terminée. Fondateur, Founder MCP et AI Manager n’ont pas été redéployés.\n'
