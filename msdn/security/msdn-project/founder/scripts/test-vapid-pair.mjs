// Le contrôle hors ligne doit accepter une vraie paire, refuser une paire fausse et des formats invalides.
import assert from "node:assert/strict";
import { checkVapidPair } from "../tools/vapid-check.mjs";
const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const jp = await crypto.subtle.exportKey("jwk", kp.publicKey);
const jk = await crypto.subtle.exportKey("jwk", kp.privateKey);
const pub = Buffer.concat([Buffer.from([4]), Buffer.from(jp.x, "base64url"), Buffer.from(jp.y, "base64url")]).toString("base64url");
assert.equal((await checkVapidPair(pub, jk.d)).ok, true, "vraie paire acceptée");
const other = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const jo = await crypto.subtle.exportKey("jwk", other.privateKey);
const wrong = await checkVapidPair(pub, jo.d);
assert.equal(wrong.ok, false, "paire fausse refusée");
assert.match(wrong.reason, /ne correspond pas/);
assert.equal((await checkVapidPair("court", jk.d)).ok, false, "format public refusé");
assert.equal((await checkVapidPair(pub, "court")).ok, false, "format privé refusé");
console.log("test-vapid-pair: OK");
