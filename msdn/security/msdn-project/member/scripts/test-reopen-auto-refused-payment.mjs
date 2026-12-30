// Les anciens refus automatiques sans preuve sont réouverts en attente ; seuls les refus explicites restent terminaux.
import assert from "node:assert/strict";
import fs from "node:fs";
const s = fs.readFileSync("server/payment-status.js", "utf8");
assert.match(s, /order\.providerTerminal===true/);
assert.match(s, /order\.status==="failed"\|\|order\.status==="expired"/);
assert.match(s, /order\.autoExpired===true&&order\.provider!=="moneyfusion"&&komipayStatusReference\(order\)/);
assert.match(s, /status:"pending",providerTerminal:false,verificationRequired:true,manualReviewRequired:true/);
assert.match(s, /paymentRequests\/\$\{user\.uid\}\/\$\{reference\}\/status/);
assert.match(s, /campaignRequests/);
assert.match(s, /depositRequests/);
const transitions = (s.match(/cur\.status!=="pending"&&cur\.status!=="failed"/g) || []).length;
assert.ok(transitions >= 4, "chaque activation garde la transition idempotente pending/failed -> paid");
console.log("test-reopen-uncertain-payment: OK");
