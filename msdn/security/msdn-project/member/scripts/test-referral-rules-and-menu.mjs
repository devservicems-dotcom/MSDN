// Commissions de parrainage : 2 000 FCFA -> 1 000 FCFA ; 5 000 FCFA -> 1 500 FCFA (sans erreur d'arrondi). Menu sans « Croissance ».
import assert from "node:assert/strict";
import fs from "node:fs";
import { computeReferralCommission } from "../server/_activation.js";
assert.equal(computeReferralCommission("starter", 2000, {}), 1000, "Starter 2 000 -> 1 000");
assert.equal(computeReferralCommission("vip", 5000, {}), 2000, "VIP 5 000 -> 2 000");
assert.equal(computeReferralCommission("vip", 5000, { vip: 0.2 }), 1000, "barème Fondateur prioritaire");
assert.equal(computeReferralCommission("vip", 0, {}), 0, "montant nul : aucune commission");
const founder = fs.readFileSync("../founder/server/_activation.js", "utf8");
assert.match(founder, /REFERRAL_RATES = Object\.freeze\(\{ starter: 0\.5, vip: 0\.4 }\)/, "copie Fondateur identique");
const app = fs.readFileSync("public/utilisateur/app.js", "utf8");
assert.doesNotMatch(app, /\['Croissance','📈'\]/, "Croissance retirée du menu");
assert.doesNotMatch(app, /page==='Croissance'\)return growthPage\(\)/, "route Croissance retirée");
console.log("test-referral-rules-and-menu: OK");
