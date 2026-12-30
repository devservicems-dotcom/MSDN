// Profil modifiable (identité et présentation), données financières protégées, Pass requis pour le support et tickets fermés après 48 h.
import assert from "node:assert/strict";
import fs from "node:fs";
const rulesText = fs.readFileSync("database.rules.json", "utf8");
const rulesFounderText = fs.readFileSync("../founder/database.rules.json", "utf8");
const rulesShopText = fs.readFileSync("../../../shop/MS_DIGITAL_SHOP/firebase/database.rules.json", "utf8");
for (const text of [rulesText, rulesFounderText, rulesShopText]) {
  const root = JSON.parse(text);
  const writeRule = root.rules?.users?.["$uid"]?.[".write"] || "";
  assert.ok(writeRule.includes("newData.child('balance').val() === data.child('balance').val()"), "solde protégé");
  assert.ok(writeRule.includes("newData.child('taskBalance').val() === data.child('taskBalance').val()"), "solde tâches protégé");
  assert.ok(writeRule.includes("newData.child('planStatus').val() === data.child('planStatus').val()"), "abonnement protégé");
  assert.ok(writeRule.includes("newData.child('commissionBalance').val() === data.child('commissionBalance').val()"), "commissions protégées");
  assert.ok(!/newData\.child\('(name|country|profession|bio)'\)\.val\(\)\s*===\s*data\.child\('\1'\)\.val\(\)/.test(writeRule), "champs d'identité modifiables");
}
assert.equal(rulesText, rulesFounderText, "règles Membres et Fondateur identiques");
assert.equal(rulesText, rulesShopText, "règles Membres et Shop identiques");
const app = fs.readFileSync("public/utilisateur/app.js", "utf8");
assert.match(app, /Modifie ton nom, ton téléphone, ton pays, ta profession, ta présentation et ta photo de profil/, "formulaire de profil modifiable");
assert.match(app, /const profilePatch=\{uid:user\.uid,email:user\.email\|\|profile\?\.email\|\|'',name,phone,country,profession,bio,avatarUrl/, "patch profil complet");
assert.match(app, /await updateProfile\(user,\{displayName:name\}\)/, "Firebase Auth reçoit le nom");
assert.match(app, /Les soldes et les droits du compte restent protégés/, "protection métier annoncée");
const sup = fs.readFileSync("server/support-messages.js", "utf8");
assert.match(sup, /SUPPORT_WINDOW_MS = 48 \* 60 \* 60 \* 1000/);
assert.match(sup, /Number\(m\.at\) >= visibleSince/, "messages masqués après 48 h");
assert.match(sup, /Un Pass actif est requis pour écrire au support/, "Pass requis pour écrire");
const exp = fs.readFileSync("server/support-ticket-expiry.js", "utf8");
assert.match(exp, /closedBy`\] = "auto-48h"/, "fermeture automatique tracée");
const wk = fs.readFileSync("src/worker.js", "utf8");
assert.match(wk, /closeExpiredSupportTickets\(\)/, "tâche planifiée branchée");
console.log("test-profile-lock-support-48h: OK — identité modifiable, finances protégées, support 48 h conservé");
