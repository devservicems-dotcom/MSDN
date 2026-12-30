// Les formulaires Diffuseur (preuve, signalement, partage) doivent être liés sur la page Diffuseur, pas seulement dans Tâches.
import assert from "node:assert/strict";
import fs from "node:fs";
const app = fs.readFileSync("public/utilisateur/app.js", "utf8");
const bc = app.indexOf("function bindContent(){");
assert.ok(bc > 0, "bindContent trouvé");
const body = app.slice(bc, bc + 400);
assert.match(body, /bindTaskForms\(document\);/, "bindContent lie les formulaires Diffuseur");
const bt = app.indexOf("function bindTaskForms(root){");
const btBody = app.slice(bt, app.indexOf("\nfunction ", bt + 30));
assert.match(btBody, /\.diffuseurSubmit/, "preuve liée");
assert.match(btBody, /#diffuseurReportForm/, "signalement lié");
assert.match(btBody, /\.statusCodeBtn/, "partage lié");
console.log("test-diffuseur-forms-bound: OK");
