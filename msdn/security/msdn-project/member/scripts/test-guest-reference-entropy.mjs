// La référence de commande invité (jeton de téléchargement) doit être générée avec un aléatoire cryptographique.
import assert from "node:assert/strict";
import fs from "node:fs";
const s = fs.readFileSync("server/guest-checkout.js", "utf8");
assert.doesNotMatch(s, /Math\.random\(\)[^\n]*reference|reference[^\n]*Math\.random\(\)/, "plus de Math.random dans la référence");
assert.match(s, /crypto\.getRandomValues\(new Uint8Array\(18\)\)/, "aléatoire cryptographique");
const dl = fs.readFileSync("server/guest-download.js", "utf8");
assert.match(dl, /\^MSDN-guest-\[A-Za-z0-9_-\]\{8,120\}\$/, "format de référence accepté par le téléchargement");
console.log("test-guest-reference-entropy: OK");
