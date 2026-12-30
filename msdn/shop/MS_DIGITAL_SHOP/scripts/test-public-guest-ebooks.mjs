import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const appRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const read = (relative) => fs.readFileSync(path.join(appRoot, relative), 'utf8');
const rulesFiles = [
  '../../security/msdn-project/member/database.rules.json',
  '../../security/msdn-project/founder/database.rules.json',
  'firebase/database.rules.json',
];
for (const file of rulesFiles) {
  const rules = JSON.parse(fs.readFileSync(path.resolve(appRoot, file), 'utf8'));
  const node = rules.rules.msdn.v3.publicMarketplace;
  assert.equal(node['.read'], true, `${file}: catalogue public lisible sans session`);
  assert.match(node['.write'], /auth != null/, `${file}: écriture globale protégée`);
  assert.match(node.$id['.write'], /auth != null/, `${file}: écriture par produit protégée`);
}
const cart = read('src/components/shop/CartView.tsx');
const guest = read('src/lib/guest-checkout.ts');
const route = read('src/routes/api/public/shop-product.ts');
const hook = read('src/components/shop/useProducts.ts');
assert.match(cart, /signInAnonymously\(auth\(\)\)/);
assert.match(cart, /guestEmail: guestEmail\.trim\(\)\.toLowerCase\(\)/);
assert.match(cart, /isGuestEbookCart\(payItems\)/);
assert.match(guest, /items\.every\(\(item\) => item\.type === "ebook"\)/);
assert.match(guest, /isValidGuestEmail/);
assert.match(route, /admin\.read\("msdn\/v3\/publicEbooks"/);
assert.match(route, /status !== "published"/);
assert.match(route, /fileUrl|url/);
assert.match(route, /source: "member-marketplace"/);
assert.ok(route.includes("max-age=60"), "Cache court du catalogue public");
// Public product metadata is returned as an explicit allow-list and does not expose fileUrl/url.
const metadataBlock = route.slice(route.indexOf('return [{'), route.indexOf('}];', route.indexOf('return [{')));
assert.doesNotMatch(metadataBlock, /fileUrl:|url:/, 'Aucun lien direct du fichier n’est exposé');
assert.match(hook, /fetch\(shopPath\("\/api\/public\/shop-product"\)/);
console.log('Catalogue public + achat invité e-books : accès sans compte, e-mail requis, liens PDF privés.');
