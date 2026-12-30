// La réponse KomiPay doit rester lisible même précédée d'un avertissement PHP,
// d'une marque d'ordre d'octets, ou avec dataTransaction en texte JSON.
import assert from "node:assert/strict";
import { parseProviderBody, transactionReference, redirectFrom, verifiableReference } from "../server/_komipay-response.js";

const doc = { code: 200, statut: true, protocol3ds: 2, etat: "ATTENTE", dataTransaction: { carte: "MASTERCARD", reference_transaction: "KP2026ABC123", reference_externe: "MSDN-abc" }, redirect_portail_auth: "https://komipay.com/auth/xyz" };
const read = (raw) => { const { data } = parseProviderBody(raw); return { ref: transactionReference(data, { exclude: ["MSDN-abc"] }), url: redirectFrom(data) }; };
const expected = { ref: "KP2026ABC123", url: "https://komipay.com/auth/xyz" };

assert.deepEqual(read(JSON.stringify(doc)), expected, "réponse documentée");
assert.deepEqual(read("\uFEFF" + JSON.stringify(doc)), expected, "marque d'ordre d'octets");
assert.deepEqual(read("<br />\n<b>Notice</b>: Undefined index {x} in /var/www/api.php on line 12<br />\n" + JSON.stringify(doc)), expected, "avertissement PHP avant le JSON");
assert.deepEqual(read(JSON.stringify(doc) + "\n<!-- fin -->"), expected, "texte après le JSON");
assert.deepEqual(read(JSON.stringify(JSON.stringify(doc))), expected, "JSON encodé deux fois");
assert.deepEqual(read(JSON.stringify({ ...doc, dataTransaction: JSON.stringify(doc.dataTransaction) })), expected, "dataTransaction en texte JSON");

assert.equal(parseProviderBody("").empty, true, "corps vide signalé comme vide");
assert.deepEqual(parseProviderBody("<html><title>502</title></html>").data, {}, "page HTML : aucune donnée inventée");
assert.deepEqual(parseProviderBody("[1,2]").data, {}, "tableau : aucune donnée");

assert.equal(verifiableReference("KP/2026/00012"), "KP/2026/00012", "référence avec barres obliques");
assert.equal(verifiableReference("aGVsbG8rd29ybGQ="), "aGVsbG8rd29ybGQ=", "référence encodée");
assert.equal(verifiableReference("https://komipay.com/x"), "", "une adresse n'est pas une référence");
assert.equal(verifiableReference("ATTENTE"), "", "un état n'est pas une référence");
console.log("test-komipay-tolerant-body: OK");
