#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail
echo "--- Runner ---"
sv status "$PREFIX/var/service/ms-agent-runner" || true
echo "--- Tunnel ---"
sv status "$PREFIX/var/service/ms-agent-tunnel" || true
echo "--- URL HTTPS connue ---"
grep -Eo 'https://[a-zA-Z0-9-]+\.trycloudflare\.com' "$HOME/.local/share/ms-agent-studio-runner/tunnel/current" 2>/dev/null | tail -1 || true
echo "--- Santé locale ---"
TOKEN="$(sed -n 's/^RUNNER_TOKEN=//p' "$HOME/.config/ms-agent-studio-runner/runner.env" 2>/dev/null || true)"
[ -n "$TOKEN" ] && curl -fsS -H "Authorization: Bearer $TOKEN" http://127.0.0.1:8787/health || true
echo
