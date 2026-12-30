import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const worker = await readFile(new URL("src/worker.js", root), "utf8");
const shortLink = await readFile(new URL("server/shop-short-link.js", root), "utf8");
const reminder = await readFile(new URL("server/shop-abandoned-cart-reminder.js", root), "utf8");
const shopRoute = await readFile(new URL("../../../shop/MS_DIGITAL_SHOP/src/routes/api/public/shop-abandoned-cart.ts", root), "utf8").catch(() => "");

assert.match(worker, /h_shop_short_link/);
assert.match(worker, /url\.pathname\.startsWith\("\/s\/"\)/);
assert.match(shortLink, /\/shop\/\?boutique=/);
assert.match(shortLink, /\/shop\/\?produit=/);
assert.match(shortLink, /status === "published"/);
assert.match(shortLink, /new Response\(null, \{ status: 302, headers: \{ location: new URL\(destination, url\.origin\)\.href/);
assert.doesNotMatch(shortLink, /return Response\.redirect\(String\(/);
assert.match(reminder, /reminder\.consent !== true/);
assert.match(reminder, /dueAt/);
assert.match(reminder, /sendWithMemberGmail/);
assert.match(reminder, /status: "sent"/);
assert.match(reminder, /unsubscribe: true/);
assert.match(worker, /runShopAbandonedCartReminders\(\)/);
if (shopRoute) {
  assert.match(shopRoute, /requireFirebaseUser/);
  assert.match(shopRoute, /action: z\.literal\("clear"\)/);
  assert.match(shopRoute, /action: z\.literal\("upsert"\)/);
}
console.log("OK — liens courts MS CHOP et rappels de panier soumis au consentement.");
