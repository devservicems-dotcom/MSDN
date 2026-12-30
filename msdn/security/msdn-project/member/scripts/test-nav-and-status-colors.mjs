// Bouton « + » du statut en bleu (plus de vert) et libellés lisibles dans la barre du bas.
import assert from "node:assert/strict";
import fs from "node:fs";
const css = fs.readFileSync("public/utilisateur/theme-msdn-blue.css", "utf8");
assert.match(css, /\.status-card\.status-add \.status-av:after\{background:#155eef!important/, "badge statut bleu");
assert.match(css, /\.mobile-bottom-nav>button small,\.mobile-bottom-nav>button span[^{]*\{color:#0b1f44!important/, "libellés de la barre lisibles");
assert.match(css, /\.mobile-bottom-nav>button\.active small[^{]*\{color:#155eef!important/, "élément actif lisible");
for (const f of ["index.html"]) {
  const html = fs.readFileSync("public/utilisateur/" + f, "utf8");
  assert.match(html, /theme-msdn-blue\.css\?v=2026[0-9]{4}-[a-z0-9-]+/, "version de cache mise à jour");
}
console.log("test-nav-and-status-colors: OK");
