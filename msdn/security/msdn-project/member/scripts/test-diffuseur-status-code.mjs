// Statut WhatsApp du jour : calcul du code, contrôle serveur à la soumission, route, interface et affichage Fondateur.
import assert from "node:assert/strict";
import fs from "node:fs";
import { dailyStatusCode, todayKey } from "../server/_diffuseur-rules.js";

const ALPHA = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/;
const c = dailyStatusCode("u1", "c1", "2026-11-20");
assert.match(c, ALPHA, "format : 6 caractères sans confusions");
assert.equal(c, dailyStatusCode("u1", "c1", "2026-11-20"), "stable pour un même jour");
assert.notEqual(c, dailyStatusCode("u1", "c1", "2026-11-21"), "change chaque jour");
assert.notEqual(c, dailyStatusCode("u2", "c1", "2026-11-20"), "propre à chaque membre");
assert.notEqual(c, dailyStatusCode("u1", "c2", "2026-11-20"), "propre à chaque campagne");
assert.equal(todayKey(Date.UTC(2026, 10, 20, 23, 30)), "2026-11-21", "bascule à minuit à Niamey (UTC+1)");
assert.equal(todayKey(Date.UTC(2026, 10, 20, 10, 0)), "2026-11-20");

const sub = fs.readFileSync("server/diffuseur-submit.js", "utf8");
assert.match(sub, /statusCode !== dailyStatusCode\(user\.uid, campaignId, statusDay\)/, "code du jour contrôlé côté serveur");
assert.match(sub, /statusCode, statusDay,/, "code enregistré avec la preuve");
assert.ok(sub.indexOf("dailyStatusCode(user.uid") < sub.indexOf("Promise.all(["), "contrôle avant toute écriture");

const worker = fs.readFileSync("src/worker.js", "utf8");
assert.match(worker, /'diffuseur-status-code': h_diffuseur_status_code/);

const app = fs.readFileSync("public/utilisateur/app.js", "utf8");
assert.match(app, /name="statusCode"/, "champ du code dans le formulaire");
assert.match(app, /statusCodeBtn/, "bouton « Obtenir mon code du jour »");
assert.match(app, /fetch\('\/fn\/diffuseur-status-code'/);
assert.match(app, /statusCode:String\(fd\.get\('statusCode'\)/, "code envoyé avec la preuve");

const fapp = fs.readFileSync("../founder/public/fondateur/assets/js/app.js", "utf8");
assert.match(fapp, /Code du jour \(statut WhatsApp\)/, "code visible dans la revue Fondateur");

console.log("test-diffuseur-status-code: OK");
