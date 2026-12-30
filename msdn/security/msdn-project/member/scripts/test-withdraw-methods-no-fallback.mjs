// Les moyens de retrait viennent exclusivement de Fondateur → Moyens de retrait.
// Les méthodes historiques restent limitées au Niger; les autres pays sont sur liste explicite.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const ui = readFileSync("public/utilisateur/app.js", "utf8");
const server = readFileSync("server/withdrawal-action.js", "utf8");
assert.doesNotMatch(ui, /configuredMethods\.length\?configuredMethods:\[/u, "Liste de secours codée en dur dans l'écran de retrait.");
assert.match(ui, /function wdEligibleMethods\(countryCode\)/u);
assert.match(ui, /Array\.isArray\(m\.countries\).*:\['NE'\]/u, "Les anciennes méthodes sans pays doivent rester Niger uniquement.");
assert.match(ui, /Aucun moyen validé pour/u, "Message clair attendu quand aucun moyen n'est validé pour le pays.");
assert.doesNotMatch(server, /fallbackNames/u, "Le serveur ne doit accepter aucun moyen hors configuration Fondateur.");
assert.match(server, /const supportedCountries = Array\.isArray\(configured\?\.countries\)/u);
assert.match(server, /supportedCountries\.includes\(countryCode\)/u, "Le serveur doit valider le pays pour la méthode choisie.");
assert.match(server, /supportedCountries\.includes\(countryCode\)/u, "Le serveur doit valider le pays avant le débit.");
assert.match(server, /countryCode,/u, "Le pays doit être enregistré sur la demande de retrait.");
console.log("Retraits Membres : moyens actifs, pays autorisés et fallback Niger uniquement : OK.");
