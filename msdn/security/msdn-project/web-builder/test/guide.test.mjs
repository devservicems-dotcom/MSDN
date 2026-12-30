import test from "node:test";
import assert from "node:assert/strict";
import { scanText, SECRET_KEY_RE } from "../src/lib/validate.js";
import { GUIDE_HTML } from "../src/lib/guide.js";

test("les clés secrètes sont bloquées, les clés publiques passent", () => {
  assert.ok(SECRET_KEY_RE.test("sk_live_" + "a".repeat(24)));
  assert.equal(scanText("app.js", "const k='sk_live_" + "a".repeat(24) + "'").length, 1);
  assert.equal(scanText("app.js", "const k='AIzaSyExemplePublicFirebase'; const p='pk_live_abc'").length, 0);
});
test("le guide explique les variables", () => assert.match(GUIDE_HTML, /window\.MSDN_ENV/));
