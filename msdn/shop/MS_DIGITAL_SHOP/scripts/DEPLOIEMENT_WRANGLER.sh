#!/usr/bin/env bash
set -euo pipefail
ARCHIVE_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
GLOBAL_SCRIPT="$ARCHIVE_ROOT/DEPLOIEMENT_WRANGLER.sh"
if [[ -x "$GLOBAL_SCRIPT" ]]; then
  exec "$GLOBAL_SCRIPT" "$@"
fi
cat >&2 <<MSG
Aucun script global DEPLOIEMENT_WRANGLER.sh n'est inclus à la racine de cette archive.
Consulte : $ARCHIVE_ROOT/rapports/INSTRUCTIONS_DEPLOIEMENT_WRANGLER.md
Chaque Worker doit être déployé depuis son propre dossier Wrangler.
MSG
exit 2
