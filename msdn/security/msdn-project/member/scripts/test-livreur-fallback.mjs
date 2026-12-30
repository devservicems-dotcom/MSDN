// Si le Worker msdn-delivery n'est pas déployé, /livreur ne doit jamais rester un lien mort :
// le Worker Membres redirige vers le portail livreur servi par MS CHOP.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const memberRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const src = readFileSync(resolve(memberRoot, "src/worker.js"), "utf8");
const start = src.indexOf('url.pathname === "/livreur"');
assert.ok(start > 0, "Secours /livreur absent du Worker Membres.");
const block = src.slice(start, start + 900);
assert.match(block, /Response\.redirect\(`\$\{url\.origin\}\/shop\/livreur/u, "La redirection doit rester sur le même domaine, vers /shop/livreur.");
assert.ok(src.indexOf('url.pathname === "/livreur"') < src.indexOf("const assetResponse = await serveAsset"), "Le secours doit précéder le service des fichiers statiques.");
// Exécution réelle de la logique de redirection
const fn = new Function("url", "request", `${block.slice(block.indexOf("{") + 1, block.indexOf("return Response.redirect") )} return \`\${url.origin}/shop/livreur\${rest}\${url.search}\`;`);
const run = (href) => fn(new URL(href), { method: "GET" });
assert.equal(run("https://msdigitalnetwork.site/livreur/"), "https://msdigitalnetwork.site/shop/livreur");
assert.equal(run("https://msdigitalnetwork.site/livreur?x=1"), "https://msdigitalnetwork.site/shop/livreur?x=1");
assert.equal(run("https://msdigitalnetwork.site/livreur/missions"), "https://msdigitalnetwork.site/shop/livreur/missions");
console.log("Secours /livreur → /shop/livreur : OK.");
