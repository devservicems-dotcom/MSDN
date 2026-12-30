// Pass requis pour tous les formulaires de l'espace membre : contrôle central, exemptions limitées.
import assert from "node:assert/strict";
import fs from "node:fs";
const app = fs.readFileSync("public/utilisateur/app.js", "utf8");
assert.match(app, /document\.addEventListener\('submit',e=>\{/, "contrôle central des envois");
assert.match(app, /\},true\);/, "phase de capture : passe avant les gestionnaires");
assert.match(app, /if\(hasActivePass\(\)\)return;/, "Pass actif = envoi autorisé");
assert.match(app, /PASS_EXEMPT_PAGES=\['Abonnement','Paramètres'\]/, "exemptions : abonnement et paramètres");
assert.match(app, /f\.id==='profileRepair'/, "création de profil autorisée sans Pass");
assert.match(app, /f\.id==='memberProfileForm'/, "modification du profil et de la photo autorisée sans Pass");
assert.match(app, /function freeMemberRestrictedPage\(name\)\{return !hasPaidAccess\(\)&&!\['Accueil','Abonnement','Mon profil'/, "Mon profil est accessible sans Pass");
assert.match(app, /Un Pass actif est requis pour utiliser ce formulaire/);
console.log("test-pass-forms-guard: OK");
