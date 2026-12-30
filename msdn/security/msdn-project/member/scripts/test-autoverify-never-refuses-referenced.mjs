// Toutes les commandes non finales expirent après 30 minutes, y compris celles déjà transmises au fournisseur.
import assert from "node:assert/strict";
import fs from "node:fs";
const s = fs.readFileSync("server/payment-auto-verify.js", "utf8");
assert.match(s, /PAYMENT_EXPIRY_MS = 30 \* 60 \* 1000/);
assert.doesNotMatch(s, /if \(notInitiated\(order\)\)/);
assert.match(s, /status: "expired"/);
assert.match(s, /Paiement non confirmé : expiration automatique après 30 minutes/);
// Une commande déjà transmise au fournisseur reste revérifiable (voir test-payment-resume-30m-ui).
assert.match(s, /current\.referenceTransaction \|\| current\.providerInitiatedAt/);
assert.match(s, /protectedPending/);
console.log("test-autoverify-expire-all-pending: OK");
