// Formations : libellés sobres et mise en page ; textes membres : « équipe » (et non « Fondateur ») ; clés de code intactes.
import assert from "node:assert/strict";
import fs from "node:fs";
const app = fs.readFileSync("public/utilisateur/app.js", "utf8");
assert.match(app, /class="panel formations-page"/, "page Formations redessinée");
assert.doesNotMatch(app, /<h2>📚 Formations<\/h2>/, "titre sans emoji");
assert.match(app, /'Inclus avec '/, "libellé Inclus");
assert.match(app, /'Requiert '/, "libellé Requiert");
assert.match(app, /replace\(\/\\p\{Extended_Pictographic\}\/gu,''\)/, "emojis retirés des descriptions");
const visible = app.split("\n").filter(l => /Fondateur|fondateur/.test(l) && !/page===|co-fondateur/.test(l));
assert.equal(visible.length, 0, "aucun texte « Fondateur » visible par les membres");
assert.match(app, /page==='Fondateur'/, "clé de route conservée");
const css = fs.readFileSync("public/utilisateur/theme-msdn-blue.css", "utf8");
assert.match(css, /\.formations-page \.card-grid\{display:grid;grid-template-columns:1fr 1fr/);
console.log("test-formations-and-wording: OK");
