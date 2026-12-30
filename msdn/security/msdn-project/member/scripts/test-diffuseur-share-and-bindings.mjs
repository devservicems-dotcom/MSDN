// Partage de la publication (fichier visuel + code du jour), vues lues dans la vidéo, plafond Fondateur,
// et liaison des boutons après redessin (file post-rendu, sans double liaison).
import assert from "node:assert/strict";
import fs from "node:fs";
const app = fs.readFileSync("public/utilisateur/app.js", "utf8");
assert.match(app, /Partager ma publication/, "bouton Partager");
assert.doesNotMatch(app, /Obtenir mon code du jour/, "ancien bouton retiré");
assert.match(app, /fetch\(mediaUrl,\{mode:'cors',cache:'no-store'\}\)/, "fichier visuel récupéré pour partage");
assert.match(app, /navigator\.share\(\{files:\[file\],title,text\}\)/, "photo jointe au partage natif");
assert.doesNotMatch(app, /Visuel de la campagne : '\+btn\.dataset\.media/, "aucun lien de photo dans le texte de partage");
assert.match(app, /navigator\.share\(\{files:\[file\],title,text\}\)/, "partage natif du fichier et du code");
assert.doesNotMatch(app, /name="declaredViews"/, "plus de saisie des vues côté membre");
assert.match(app, /Tes vues se lisent dans ta vidéo/, "explication des vues");
assert.match(app, /const declared=0;/, "preuve envoyée sans vues saisies");
assert.match(app, /afterRenderOnce\(bindContent\)/, "boutons liés après redessin");
assert.equal(app.split("afterRenderOnce(bindContent)").length - 1, 1, "une seule liaison par redessin");
const srv = fs.readFileSync("server/diffuseur-submit.js", "utf8");
assert.match(srv, /declaredViews < 0 \|\| declaredViews > 1000000/, "0 accepté (vues lues dans la vidéo)");
const ops = fs.readFileSync("../founder/server/founder/msdn-operations.mjs", "utf8");
assert.match(ops, /const viewsCap = declared > 0 \? declared : 1000000;/, "plafond Fondateur sans vues déclarées");
const fapp = fs.readFileSync("../founder/public/fondateur/assets/js/app.js", "utf8");
assert.match(fapp, /const declaredN = Math\.max\(0, Math\.floor\(Number\(declared\) \|\| 0\)\); const max = declaredN > 0 \? declaredN : 1000000;/, "revue Fondateur : plafond");
console.log("test-diffuseur-share-and-bindings: OK");
