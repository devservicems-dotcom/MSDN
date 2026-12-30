#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail
sv down "$PREFIX/var/service/ms-agent-tunnel" || true
sv down "$PREFIX/var/service/ms-agent-runner" || true
echo "Runner et tunnel arrêtés. Les fichiers de travail et le jeton sont conservés."
