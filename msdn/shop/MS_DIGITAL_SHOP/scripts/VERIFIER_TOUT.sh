#!/usr/bin/env bash
# Exécute toutes les vérifications et écrit un résumé. Usage: run-all.sh <racine> <fichier résumé>
R="$1/msdn_commissions"; OUT="$2"; LOG="${OUT%.txt}.log"; : > "$OUT"; : > "$LOG"
run(){ local name="$1"; shift; echo "### $name" >> "$LOG"; if (cd "$DIR" && "$@") >> "$LOG" 2>&1; then echo "OK    | $name" >> "$OUT"; else echo "ECHEC | $name" >> "$OUT"; fi; }
# chaque script npm chaîné est exécuté séparément pour compter les réussites
chain(){ local name="$1" script="$2"; local total=0 ok=0 fails=""; local cmds; cmds=$(cd "$DIR" && node -e "const s=require('./package.json').scripts['$script'];console.log(s.split('&&').map(x=>x.trim()).join('\n'))"); while IFS= read -r c; do [ -z "$c" ] && continue; total=$((total+1)); echo "### $name :: $c" >> "$LOG"; if (cd "$DIR" && bash -c "$c") >> "$LOG" 2>&1; then ok=$((ok+1)); else fails="$fails [$c]"; fi; done <<< "$cmds"; if [ "$ok" = "$total" ]; then echo "OK    | $name ($ok/$total)" >> "$OUT"; else echo "ECHEC | $name ($ok/$total) :$fails" >> "$OUT"; fi; }
DIR="$R/shop/MS_DIGITAL_SHOP"
run "Shop — TypeScript" bunx tsc --noEmit
run "Shop — Vitest" bunx vitest run --maxWorkers=2
for s in scripts/test-*.mjs; do :; done
for s in $(cd "$DIR" && ls scripts/test-*.mjs); do run "Shop — $s" node "$s"; done
run "Shop — build" bunx vite build
DIR="$R/growth/MSDN_AI_GROWTH"
run "Growth — TypeScript" bunx tsc --noEmit
run "Growth — Vitest" bunx vitest run --maxWorkers=2
run "Growth — build" bun run build
DIR="$R/security/msdn-project/member"
run "Membres — build" npm run build
chain "Membres — npm test" test
chain "Membres — test:ui-repair" test:ui-repair
DIR="$R/security/msdn-project/founder"
run "Fondateur — build" npm run build
chain "Fondateur — npm test" test
chain "Fondateur — test:ui-repair" test:ui-repair
DIR="$R/security/msdn-project"
for s in scripts/test-pwa-static.mjs scripts/test-shop-entry-and-app-branding.mjs scripts/test-unified-firebase-rules.mjs delivery/scripts/test-delivery-worker-routing.mjs founder-mcp/scripts/smoke.mjs msdn-ai-manager/scripts/test-manager-schema.mjs msdn-ai-manager/scripts/test-manager-ui.mjs member/scripts/test-payment-founder-member-relay.mjs; do run "Commun — $s" node "$s"; done
# syntaxe
DIR="$R"; n=0; bad=0; while IFS= read -r f; do n=$((n+1)); node --check "$f" >> "$LOG" 2>&1 || { bad=$((bad+1)); echo "syntax: $f" >> "$LOG"; }; done < <(find "$R" \( -name '*.js' -o -name '*.mjs' \) -not -path '*/node_modules/*' -not -path '*/dist/*' -not -path '*/.output/*' -not -path '*/.wrangler/*' -not -path '*/.oj-cache/*' -not -path '*/.tanstack/*')
[ "$bad" = 0 ] && echo "OK    | Syntaxe JavaScript ($n fichiers)" >> "$OUT" || echo "ECHEC | Syntaxe JavaScript ($bad/$n en erreur)" >> "$OUT"
nj=0; bj=0; while IFS= read -r f; do nj=$((nj+1)); python3 -c "import json,sys;json.load(open(sys.argv[1]))" "$f" 2>>"$LOG" || bj=$((bj+1)); done < <(find "$R" -name '*.json' -not -path '*/node_modules/*' -not -path '*/dist/*' -not -path '*/.output/*' -not -name 'tsconfig*.json' -not -path '*/.wrangler/*' -not -path '*/.tanstack/*')
[ "$bj" = 0 ] && echo "OK    | JSON valides ($nj)" >> "$OUT" || echo "ECHEC | JSON ($bj/$nj invalides)" >> "$OUT"
nt=0; bt=0; while IFS= read -r f; do nt=$((nt+1)); python3 -c "import tomllib,sys;tomllib.load(open(sys.argv[1],'rb'))" "$f" 2>>"$LOG" || bt=$((bt+1)); done < <(find "$R" -name 'wrangler.toml' -not -path '*/node_modules/*')
[ "$bt" = 0 ] && echo "OK    | wrangler.toml valides ($nt)" >> "$OUT" || echo "ECHEC | wrangler.toml ($bt/$nt invalides)" >> "$OUT"
ns=0; bs=0; while IFS= read -r f; do ns=$((ns+1)); bash -n "$f" 2>>"$LOG" || bs=$((bs+1)); done < <(find "$R" -name '*.sh' -not -path '*/node_modules/*')
[ "$bs" = 0 ] && echo "OK    | Scripts shell valides ($ns)" >> "$OUT" || echo "ECHEC | Scripts shell ($bs/$ns invalides)" >> "$OUT"
echo "TERMINE" >> "$OUT"
