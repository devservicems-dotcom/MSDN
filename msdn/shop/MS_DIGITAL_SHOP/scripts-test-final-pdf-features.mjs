import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const read = (path) => readFile(resolve(root, path), "utf8");
const [share, seller, storeRoute, storeRecord, pixels, cart, abandonRoute, workerShort] = await Promise.all([
  read("src/lib/product-share.ts"),
  read("src/components/shop/SellerSpace.tsx"),
  read("src/routes/api/public/shop-store.ts"),
  read("src/lib/shop-records.ts"),
  read("src/components/shop/SellerMarketingPixels.tsx"),
  read("src/components/shop/CartView.tsx"),
  read("src/routes/api/public/shop-abandoned-cart.ts"),
  read("../../security/msdn-project/member/server/shop-short-link.js"),
]);

assert.match(share, /new URL\("\/shop\/", new URL\(MSDN_URL\)\.origin\)/);
assert.match(share, /url\.searchParams\.set\("produit", productId\)/);
assert.match(seller, /window\.location\.origin}\/s\//);
assert.match(storeRoute, /slugOwner/);
assert.match(storeRoute, /metaPixelId: z\.string\(\)\.max\(32\)\.regex\(\/\^\\d\*\$\/u\)/);
assert.match(storeRecord, /metaPixelId: tolerantText/);
assert.match(storeRecord, /tiktokPixelId: tolerantText/);
assert.match(seller, /ID Meta Pixel/);
assert.match(seller, /ID TikTok Pixel/);
assert.match(pixels, /consent !== "accepted"/);
assert.match(pixels, /localStorage\.setItem\(consentKey, value\)/);
assert.match(pixels, /https:\/\/connect\.facebook\.net/);
assert.match(pixels, /https:\/\/analytics\.tiktok\.com/);
assert.match(cart, /cartReminderConsent/);
assert.match(cart, /Recevoir un seul rappel par e-mail/);
assert.match(cart, /Commander via WhatsApp/);
assert.match(abandonRoute, /requireFirebaseUser/);
assert.match(abandonRoute, /consent: true/);
assert.match(workerShort, /startsWith\("p_"\)/);
assert.match(workerShort, /status === "published"/);
console.log("OK — liens courts, pixels soumis au consentement, WhatsApp et rappel de panier.");
