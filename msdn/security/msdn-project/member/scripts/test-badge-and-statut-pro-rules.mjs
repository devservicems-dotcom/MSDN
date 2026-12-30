// Badge doré : abonnement Partenaire actif vérifié ; le membre ne peut pas s'accorder un abonnement ou une approbation lui-même.
import assert from "node:assert/strict";
import fs from "node:fs";
const app = fs.readFileSync("public/utilisateur/app.js", "utf8");
assert.match(app, /function badgeVerified\(\)\{return partnerIsActive\(\)\}/, "règle du badge partenaire actif");
assert.doesNotMatch(app, /partnerIsActive\(\)\?' <span class="msdn-verified-badge">/, "badge visible pour un abonnement partenaire vérifié actif");
assert.doesNotMatch(app, /<span class="msdn-verified-badge">✓ Vérifié<\/span><\/h2>/, "titre Centre Partenaire conditionnel");
for (const f of ["database.rules.json", "../founder/database.rules.json"]) {
  const r = fs.readFileSync(f, "utf8");
  assert.match(r, /newData\.child\('statusProApproved'\)\.val\(\) === data\.child\('statusProApproved'\)\.val\(\)/, `verrou Statut Pro dans ${f}`);
}
assert.equal(fs.readFileSync("database.rules.json","utf8"), fs.readFileSync("../founder/database.rules.json","utf8"), "règles identiques");
console.log("test-badge-and-statut-pro-rules: OK");
