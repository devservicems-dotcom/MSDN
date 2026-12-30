import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "..");
const read = (path) => readFileSync(resolve(root, path), "utf8");

const shopEntry = read("../../shop/MS_DIGITAL_SHOP/src/routes/index.tsx");
assert.match(shopEntry, /function ShopLanding\(\)\s*\{\s*return <ShopApp \/>;\s*\}/);
assert.doesNotMatch(shopEntry, /Marketplace digitale au Niger et en Afrique|Découvrir le catalogue|Ouvrir mon espace MSDN/);

const shopApp = read("../../shop/MS_DIGITAL_SHOP/src/components/shop/ShopApp.tsx");
assert.match(shopApp, /view\.name === "home" && \(/);
assert.match(shopApp, /<Catalog/);
assert.match(shopApp, /href="\/livreur\/"[\s\S]*?aria-label="Ouvrir MSDN DELIVERY, espace livreur partenaire"/);
// Menu refondu (tiroir latéral) : chaque service MSDN occupe sa propre ligne de grille, sans chevauchement.
assert.match(shopApp, /<a className="drawer-row drawer-service" href="\/livreur\/"/);
assert.match(shopApp, /<a className="drawer-row drawer-service" href="https:\/\/msdigitalnetwork\.site\/utilisateur\/"/);
const shopCss = read("../../shop/MS_DIGITAL_SHOP/src/styles.css");
assert.match(shopCss, /\.drawer-row \{[\s\S]*?width: 100%;[\s\S]*?grid-template-columns: 2\.25rem minmax\(0, 1fr\) auto;/);
assert.match(shopCss, /\.drawer-row-text > small \{[\s\S]*?overflow-wrap: anywhere;/);

const applications = read("member/public/applications/index.html");
// AI Manager et AI Growth sont des outils internes (noindex) : ils ne sont pas annoncés dans le catalogue public.
for (const privateUrl of ["https://msdigitalnetwork.site/ia/", "https://msdigitalnetwork.site/growth/"]) {
  assert.ok(!applications.includes(privateUrl), `${privateUrl} ne doit pas être exposé dans le catalogue public`);
}
assert.match(read("msdn-ai-manager/public/index.html"), /<meta name="robots" content="noindex,nofollow">/);
assert.match(read("growth-app/MSDN_AI_GROWTH/src/routes/__root.tsx"), /noindex, nofollow/);
assert.ok(existsSync(resolve(root, "member/public/application-icons/msdn-ai-manager.svg")));
assert.ok(existsSync(resolve(root, "member/public/application-icons/msdn-ai-growth.svg")));
assert.ok(existsSync(resolve(root, "msdn-ai-manager/public/icons/msdn-ai-manager-logo.png")));
assert.ok(existsSync(resolve(root, "growth-app/MSDN_AI_GROWTH/public/icons/msdn-growth-logo.png")));

const managerHtml = read("msdn-ai-manager/public/index.html");
assert.match(managerHtml, /msdn-manager-bundle-20261211\.css\?v=20261211/);
for (const oldSheet of ["msdn-manager-v62.css", "msdn-manager-v63.css", "msdn-manager-v64.css", "msdn-manager-v65.css", "msdn-modern-2027.css", "msdn-manager-simple-2027c.css"]) {
  assert.ok(read(`msdn-ai-manager/public/msdn-manager-bundle-20261211.css`).includes(`Source: ${oldSheet}`), `${oldSheet} must be included in the bundle`);
}
assert.ok(!applications.includes("/msdn-carousel.js?"), "Disabled carousel JS should not load on the app catalogue");
assert.ok(existsSync(resolve(root, "msdn-ai-manager/public/msdn-manager-bundle-20261211.css")));
assert.ok(existsSync(resolve(root, "msdn-ai-manager/public/icons/msdn-ai-manager.svg")));
assert.ok(existsSync(resolve(root, "growth-app/MSDN_AI_GROWTH/public/icons/msdn-ai-growth.svg")));

console.log("OK — entrée MS CHOP, catalogue MSDN AI Manager/Growth, logos et optimisation CSS vérifiés.");
