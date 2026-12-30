// Portefeuille : affichage simplifié sans formulaire Dépôt/Retrait, avec actions remontées.
import assert from "node:assert/strict";
import fs from "node:fs";
const app = fs.readFileSync("public/utilisateur/app.js", "utf8");
const start = app.indexOf("function walletPage(){");
const end = app.indexOf("const WD_OPERATIONAL", start);
assert.ok(start >= 0 && end > start, "générateur Portefeuille présent");
const page = app.slice(start, end);
assert.doesNotMatch(page, /walletDepositPanel\(\)/, "bloc Dépôt retiré de l’affichage");
assert.doesNotMatch(page, /data-jump=\"Retrait\"|id=\"withdrawForm\"/, "parcours Retrait retiré de l’affichage");
assert.match(app, /function walletActionsHtml\(S\).*wl-actions-top/s, "actions remontées en haut");
assert.match(app, /data-wtab=\"historique\"/, "accès à l’historique conservé");
assert.match(app, /data-jump=\"Activité\"/, "accès à l’activité conservé");
assert.match(app, /if\(page==='Portefeuille'\|\|page==='Retrait'\)return walletPage\(\);/, "route Portefeuille robuste");
console.log("test-wallet-withdraw-page: OK");
