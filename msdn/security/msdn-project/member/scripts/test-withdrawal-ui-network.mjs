import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../public/utilisateur/app.js", import.meta.url), "utf8");
const start = app.indexOf("async function wdFetchJson");
const end = app.indexOf("function planLabel", start);
assert.ok(start >= 0 && end > start, "Le client doit centraliser les appels sécurisés du portefeuille.");
const helper = app.slice(start, end);

assert.match(helper, /new AbortController\(\)/, "Les appels retrait/TOTP doivent être annulables.");
assert.match(helper, /setTimeout\([^\n]*15000\)/, "Les appels retrait/TOTP doivent avoir un délai maximum de 15 secondes.");
assert.match(helper, /controller\.abort\(\)/, "Le délai doit interrompre la requête.");
assert.match(helper, /response\.text\(\)/, "La réponse doit être lue avant le parsing JSON.");
assert.match(helper, /JSON\.parse\(raw\)/, "Une réponse JSON malformée doit être détectée.");
assert.match(helper, /withdrawal-action/, "Le workflow de retrait doit utiliser le helper réseau.");
assert.match(helper, /totpCode/, "Le code Authenticator doit accompagner la demande et être vérifié côté serveur.");
assert.match(helper, /TOTP_REQUIRED/, "Le renouvellement TOTP doit rester pris en charge.");
assert.match(helper, /Vérifie ton historique avant de réessayer/, "Les erreurs réseau doivent rappeler de vérifier l'historique.");

const server = readFileSync(new URL("../server/withdrawal-action.js", import.meta.url), "utf8");
assert.match(server, /withdrawalSubmissions/, "Le serveur doit conserver le verrou d'idempotence des demandes.");
assert.match(server, /Aucun second retrait créé/, "Une demande répétée ne doit pas créer un second retrait.");
assert.match(server, /verifyMemberWithdrawalTotp\(db, user\.uid, body\.totpCode\)/, "Le Worker doit vérifier le code TOTP du membre avant la soumission.");
assert.match(server, /TOTP_SETUP_REQUIRED|memberTotp/, "Le parcours de retrait doit bloquer les comptes sans Authenticator.");

console.log("Withdrawal UI network regression checks passed.");
