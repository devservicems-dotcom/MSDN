// Règle du propriétaire : le badge / l'espace Partenaire s'active automatiquement et gratuitement la première fois,
// puis devient payant (renouvellement). Un refus de modération n'est jamais contourné.
import assert from "node:assert/strict";
import fs from "node:fs";
const apply = fs.readFileSync("server/partner-apply.js", "utf8");
const pay = fs.readFileSync("server/payment-initiate.js", "utf8");
const app = fs.readFileSync("public/utilisateur/app.js", "utf8");

// Première fois : jamais de période offerte utilisée ET aucune demande antérieure.
assert.match(apply, /const firstFree = profile\.partnerTrialUsed !== true && !old;/, "condition de première activation");
// L'activation automatique marque la période offerte comme utilisée et ouvre 30 jours gratuits.
const auto = apply.slice(apply.indexOf("if (firstFree) {"), apply.indexOf("const row = {"));
assert.match(auto, /partnerTrialUsed`\]: true/, "la période offerte est consommée");
assert.match(auto, /30 \* 24 \* 60 \* 60 \* 1000/, "30 jours");
assert.match(auto, /amount: 0/, "gratuit la première fois");
assert.match(auto, /status: "approved"/, "activation sans validation manuelle");
// Deuxième fois : refus avec renvoi vers le renouvellement payant, avant toute écriture.
const paidGuard = apply.indexOf('if (profile.partnerTrialUsed === true) {');
assert.ok(paidGuard > 0 && paidGuard < apply.indexOf("if (firstFree) {"), "le contrôle « déjà utilisé » passe avant l'activation");
assert.match(apply, /RENOUVELLEMENT_PAYANT/, "code de renvoi vers le paiement");
assert.match(pay, /current\.partnerTrialUsed !== true/, "le renouvellement payant exige que la période offerte soit utilisée");
// Demande refusée par l'équipe : elle repasse en examen (status pending), pas d'activation automatique.
assert.match(apply, /status: "pending"/, "une demande refusée repasse en examen");
// Aucune mention « par le Fondateur » dans les messages vus par le membre.
assert.doesNotMatch(apply, /au Fondateur|par le Fondateur/, "pas de mention du Fondateur côté membre");
assert.doesNotMatch(app, /approuvé par le Fondateur|Validée par le Fondateur/, "pas de mention du Fondateur dans l'application");
assert.match(app, /Activer mon espace Partenaire/, "bouton d'activation directe");
console.log("test-partner-first-free: OK");
