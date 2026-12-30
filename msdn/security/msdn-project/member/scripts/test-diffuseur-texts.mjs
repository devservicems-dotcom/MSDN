// Page Diffuseur : textes cohérents avec la règle WhatsApp uniquement, et libellés lisibles (pas de valeur brute « all »).
import assert from "node:assert/strict";
import fs from "node:fs";
const app = fs.readFileSync("public/utilisateur/app.js", "utf8");
assert.doesNotMatch(app, /colle le lien public de ta publication/, "consigne de lien retirée");
assert.doesNotMatch(app, /envoie ta preuve et tes vues/, "intro cohérente : vues lues dans la vidéo");
assert.match(app, /Tous les réseaux/, "canal lisible");
assert.match(app, /audienceLabels\[c\.targetAudience\]/, "public lisible");
assert.match(app, /'Non précisé'/, "objectif lisible");
console.log("test-diffuseur-texts: OK");
