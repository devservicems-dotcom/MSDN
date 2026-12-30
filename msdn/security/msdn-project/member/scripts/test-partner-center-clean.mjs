// Centre Partenaire : titres sans emojis décoratifs ; styles de mise en page présents.
import assert from "node:assert/strict";
import fs from "node:fs";
const app = fs.readFileSync("public/utilisateur/app.js", "utf8");
for (const t of ["📊 Mon tableau de bord", "🤖 Studio IA", "⏱️ Accès anticipé", "🏪 Raccourcis", "📇 Carnet"]) assert.doesNotMatch(app, new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')), `emoji retiré : ${t}`);
assert.match(app, /Tableau de bord Partenaire/);
const css = fs.readFileSync("public/utilisateur/theme-msdn-blue.css", "utf8");
assert.match(css, /\.partner-center \.pc-stats\{display:grid/);
console.log("test-partner-center-clean: OK");
