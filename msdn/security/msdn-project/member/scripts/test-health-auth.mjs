import assert from "node:assert/strict";
import fs from "node:fs";
import handler from "../server/health.js";

const method = await handler(new Request("https://health.test/fn/health", { method: "POST" }));
assert.equal(method.status, 405, "Le diagnostic n'accepte que GET.");

const anonymous = await handler(new Request("https://health.test/fn/health"));
assert.equal(anonymous.status, 401, "Le diagnostic doit refuser les visiteurs anonymes.");
assert.deepEqual(await anonymous.json(), { error: "Authentification Fondateur requise." });

const source = fs.readFileSync(new URL("../server/health.js", import.meta.url), "utf8");
assert.ok(source.includes("verifyIdToken(match[1], true)"), "Le jeton Firebase doit être vérifié et sa révocation contrôlée.");
assert.ok(source.includes("decoded.uid !== ownerUid()"), "Seul le compte Fondateur principal peut consulter les diagnostics.");
assert.ok(source.indexOf("decoded.uid !== ownerUid()") < source.indexOf("const out = {"), "Aucun diagnostic ne doit être calculé avant l'autorisation.");

console.log("Health diagnostic access control: method guard, anonymous denial and owner-only Firebase identity: OK.");
