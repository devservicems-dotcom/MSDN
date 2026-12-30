// Accueil redessiné (sobre) et menu sans « Récompenses » ; le Classement reste accessible.
import assert from "node:assert/strict";
import fs from "node:fs";
const app = fs.readFileSync("public/utilisateur/app.js", "utf8");
assert.doesNotMatch(app, /\['Récompenses','🏆'\]/, "Récompenses retiré du menu");
assert.match(app, /\['Classement','🏆'\]/, "Classement conservé dans le menu");
assert.match(app, /page==='Classement'\|\|page==='Récompenses'\)return lbPage\(\)/, "routes conservées");
assert.match(app, /<section class="hm-grid"><button class="hm-c hm-formation"[^>]*data-page="Formations"/, "Formations est intégré à la grille pour former les grandes tuiles alignées");
assert.doesNotMatch(app, /Bienvenue dans ton espace/, "salutation sobre");
const css = fs.readFileSync("public/utilisateur/theme-msdn-blue.css", "utf8");
assert.match(css, /Accueil — redessin 2/);
assert.match(css, /\.hm-grid\{display:grid;grid-template-columns:1fr 1fr/);
assert.match(fs.readFileSync("public/utilisateur/index.html", "utf8"), /theme-msdn-blue\.css\?v=2026[0-9]{4}-[a-z0-9-]+/);
console.log("test-home-redesign-2: OK");
