// Diagnostic de paiement : masquage des réponses, absence du corps brut, affichage limité à la page de suivi.
import assert from "node:assert/strict";
import fs from "node:fs";
import { paymentDiagnostic } from "../server/_komipay-response.js";

const d = paymentDiagnostic({
  environment: "live", httpStatus: 200, contentType: "application/json", responseServer: "cloudflare",
  responseId: "a5d79119da6c95ef-JNB", shape: "non_json", bodyKind: "html", htmlTitle: "Just a moment… 0123456789 contact@example.com",
  rawHead: "<html><body>Erreur 1020 pour +227 90 12 34 56 sur https://secret.example/x?token=abc",
});
assert.equal(d.environment, "live");
assert.equal(d.httpStatus, 200);
assert.equal(d.shape, "non_json");
assert.match(d.htmlTitle, /\[(numéro|nombre) masqué\]/, "nombres masqués dans le titre");
assert.match(d.htmlTitle, /\[email masqué\]/, "e-mail masqué");
assert.doesNotMatch(d.excerpt, /<html>|secret\.example|token=|\+227 90/, "pas de balise, d'URL ni de numéro dans l'extrait");
assert.match(d.excerpt, /\[URL\]/);
assert.equal(Object.hasOwn(d, "rawHead"), false, "le corps brut n'est jamais renvoyé");
assert.equal(paymentDiagnostic(null), null);
assert.ok(paymentDiagnostic({ htmlTitle: "x".repeat(500) }).htmlTitle.length <= 120, "titre borné");

// Le tableau de bord ne doit plus afficher le détail technique ; la page de suivi l'affiche.
const app = fs.readFileSync("public/utilisateur/app.js", "utf8");
assert.doesNotMatch(app, /p\.providerSummary/, "tableau de bord : pas de détail technique");
assert.match(app, /paiement\?reference=\$\{encodeURIComponent\(refx\)\}/, "lien vers la page de suivi");
const page = fs.readFileSync("public/utilisateur/paiement.js", "utf8");
assert.match(page, /diagnosticBlock/);
assert.match(page, /Ne repaie pas/);
assert.match(page, /Le Pass reste inactif/);
const srv = fs.readFileSync("server/payment-status.js", "utf8");
assert.equal(srv.split("diagnostic:paymentDiagnostic(order.providerSummary)").length - 1, 4, "4 retours pending avec diagnostic");

console.log("test-komipay-diagnostic: OK");
