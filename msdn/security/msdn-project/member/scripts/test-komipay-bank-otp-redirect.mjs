import assert from "node:assert/strict";
import { deepFindRedirect, safeCardAuthRedirect, transactionReference } from "../server/_komipay-response.js";
// Portail OTP hébergé par la banque, caché dans un champ non standard : doit être retrouvé pour la carte.
const pd = { code: 200, statut: true, data: { acs: { lien_otp: "https://acs.banque-exemple.com/otp?id=9" } }, dataTransaction: { reference: "KP123456" } };
assert.equal(deepFindRedirect(pd, 0, u => safeCardAuthRedirect(u)), "https://acs.banque-exemple.com/otp?id=9");
assert.equal(deepFindRedirect(pd), ""); // hors carte : komipay.com uniquement
assert.equal(deepFindRedirect({ callback_url: "https://x.com/cb" }, 0, u => safeCardAuthRedirect(u)), ""); // jamais l'URL de retour
assert.equal(safeCardAuthRedirect("http://acs.banque.com/otp"), "");
assert.equal(transactionReference(pd), "KP123456");
console.log("OK lien OTP bancaire + référence");
