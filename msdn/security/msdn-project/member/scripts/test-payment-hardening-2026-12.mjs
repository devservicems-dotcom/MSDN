// Durcissement du 6 décembre 2026 : une réponse d'initiation n'est pas une preuve de paiement,
// le webhook MoneyFusion retrouve la commande par index, une commande transmise reste vérifiable.
import assert from "node:assert/strict";
import fs from "node:fs";
import { explicitSuccess } from "../server/_komipay-response.js";
import { moneyfusionTokenIndexPath } from "../server/_moneyfusion.js";

assert.equal(explicitSuccess({ statut: true, code: 200, message: "Transaction initiée avec succès" }), false, "Une transaction initiée n'est pas payée.");
assert.equal(explicitSuccess({ statut: true, code: 200, message: "Demande envoyée avec succès" }), false);
assert.equal(explicitSuccess({ statut: true, code: 200, message: "Paiement effectué avec succès" }), true);
assert.equal(explicitSuccess({ statut: false, code: 200, message: "Paiement effectué avec succès" }), false);

assert.equal(moneyfusionTokenIndexPath("abcDEF_123-x"), "msdn/v3/moneyfusionTokenIndex/abcDEF_123-x");
assert.equal(moneyfusionTokenIndexPath("../users"), "", "Un jeton invalide ne donne aucun chemin.");
assert.equal(moneyfusionTokenIndexPath(""), "");

const status = fs.readFileSync(new URL("../server/payment-status.js", import.meta.url), "utf8");
assert.match(status, /initialStatusConfirmed===true&&!methodSupportsStatus/, "Le raccourci d'initiation ne s'applique plus quand KomiPay permet de vérifier.");
assert.match(status, /supportsTransactionStatus\(order\.methodCode\)\|\|\(order\.gateway===true&&Boolean\(komipayStatusReference\(order\)\)\)/, "Le guichet KomiPay avec référence doit aussi tenter la vérification serveur.");
const webhook = fs.readFileSync(new URL("../server/moneyfusion-webhook.js", import.meta.url), "utf8");
assert.doesNotMatch(webhook, /orderByChild\('moneyfusionToken'\)/, "L'ancienne recherche ne trouvait aucune commande.");
assert.match(webhook, /moneyfusionVerifiedData\(body/, "Le webhook revérifie toujours auprès de MoneyFusion.");
const expiry = fs.readFileSync(new URL("../server/payment-auto-verify.js", import.meta.url), "utf8");
assert.match(expiry, /providerTerminal: !reachedProvider/);
console.log("test-payment-hardening-2026-12: OK");
