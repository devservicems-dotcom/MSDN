#!/data/data/com.termux/files/usr/bin/bash
# Provisionnement des jetons MSDN Storage. Aucune valeur de jeton n'est affichée.
set -euo pipefail
set +x

SCRIPT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
CONFIG="$SCRIPT_DIR/storage/wrangler.toml"
D1_NAME="msdn-storage-catalog"

command -v openssl >/dev/null 2>&1 || { echo "openssl manquant: pkg install openssl" >&2; exit 1; }
command -v sha256sum >/dev/null 2>&1 || { echo "sha256sum manquant: pkg install coreutils" >&2; exit 1; }
command -v npx >/dev/null 2>&1 || { echo "Node.js/npm manquant" >&2; exit 1; }

wrangler() { npx --yes wrangler "$@"; }

bucket_for() {
  # Seul Agent Studio dispose actuellement d'un adaptateur d'upload complet
  # dans le code source livré. Ne pas enregistrer les autres Workers comme
  # raccordés tant que leurs flux n'appellent pas réellement cette API.
  case "$1" in
    ms-agent-studio) echo "msdn-media-storage" ;;
    *) return 1 ;;
  esac
}

provision_one() {
  local worker="$1" bucket token hash sql
  bucket="$(bucket_for "$worker")" || { echo "Worker non autorisé: $worker" >&2; return 1; }
  token="$(openssl rand -hex 32)"
  hash="$(printf '%s' "$token" | sha256sum | awk '{print $1}')"

  # Wrangler reçoit le jeton via stdin. Il n'est jamais écrit dans le rapport.
  printf '%s' "$token" | wrangler secret put MSDN_STORAGE_API_TOKEN --name "$worker" --config "$CONFIG" >/dev/null
  unset token

  sql="INSERT INTO storage_clients(app_id,worker_name,bucket_name,role,token_hash,enabled) VALUES('$worker','$worker','$bucket','app','$hash',1) ON CONFLICT(app_id) DO UPDATE SET worker_name=excluded.worker_name,bucket_name=excluded.bucket_name,role='app',token_hash=excluded.token_hash,enabled=1,updated_at=CURRENT_TIMESTAMP;"
  wrangler d1 execute "$D1_NAME" --remote --command "$sql" --config "$CONFIG" >/dev/null
  echo "OK: $worker -> $bucket (jeton installé, empreinte enregistrée)"
}

provision_admin() {
  local token hash sql
  token="$(openssl rand -hex 32)"
  hash="$(printf '%s' "$token" | sha256sum | awk '{print $1}')"
  printf '%s' "$token" | wrangler secret put MSDN_STORAGE_ADMIN_TOKEN --name msdn-fondateur --config "$CONFIG" >/dev/null
  unset token
  sql="INSERT INTO storage_clients(app_id,worker_name,bucket_name,role,token_hash,enabled) VALUES('msdn-founder-admin','msdn-fondateur','msdn-media-storage','admin','$hash',1) ON CONFLICT(app_id) DO UPDATE SET worker_name=excluded.worker_name,bucket_name=excluded.bucket_name,role='admin',token_hash=excluded.token_hash,enabled=1,updated_at=CURRENT_TIMESTAMP;"
  wrangler d1 execute "$D1_NAME" --remote --command "$sql" --config "$CONFIG" >/dev/null
  echo "OK: jeton administrateur installé sur msdn-fondateur (valeur non affichée)"
}

case "${1:---all}" in
  --all)
    wrangler whoami --config "$CONFIG" >/dev/null
    provision_one "ms-agent-studio"
    provision_admin
    echo "Jetons posés uniquement pour les composants réellement adaptés dans ce paquet : Agent Studio et le plan de contrôle Founder."
    echo "Les autres applications ne sont volontairement pas déclarées raccordées : leurs adaptateurs spécifiques restent à intégrer et tester."
    ;;
  --one)
    [ "$#" -eq 2 ] || { echo "Usage: $0 --one NOM_DU_WORKER" >&2; exit 2; }
    wrangler whoami --config "$CONFIG" >/dev/null
    provision_one "$2"
    ;;
  --admin)
    wrangler whoami --config "$CONFIG" >/dev/null
    provision_admin
    ;;
  *) echo "Usage: $0 [--all | --one ms-agent-studio | --admin]" >&2; exit 2 ;;
esac
