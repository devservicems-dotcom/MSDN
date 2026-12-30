// Accueil, redessin 1 : styles présents, version de cache mise à jour, aucune logique du solde modifiée.
import assert from "node:assert/strict";
import fs from "node:fs";
const css = fs.readFileSync("public/utilisateur/theme-msdn-blue.css", "utf8");
assert.match(css, /Accueil — redessin 1/, "section d'accueil présente");
assert.match(css, /\.bal-card\{border:1px solid/, "carte de solde redessinée");
assert.match(css, /\.home-community\{border-radius:18px/, "bloc communauté redessiné");
assert.match(fs.readFileSync("public/utilisateur/index.html", "utf8"), /theme-msdn-blue\.css\?v=2026[0-9]{4}-[a-z0-9-]+/, "version de cache présente");
const app = fs.readFileSync("public/utilisateur/app.js", "utf8");
assert.match(app, /function balAnim\(\)/, "animation du solde conservée");
assert.match(app, /id="balanceToggle"/, "bascule d'affichage du solde conservée");
console.log("test-home-redesign-1: OK");
