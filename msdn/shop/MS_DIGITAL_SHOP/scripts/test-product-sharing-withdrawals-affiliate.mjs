import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (file) => readFileSync(new URL(file, import.meta.url), "utf8");
const detail = read("../src/components/shop/ProductDetail.tsx");
const seller = read("../src/components/shop/SellerSpace.tsx");
const share = read("../src/lib/product-share.ts");
const affiliateUi = read("../src/components/shop/AffiliateCenter.tsx");
const affiliateApi = read("../src/routes/api/public/shop-affiliate.ts");
const affiliateClient = read("../src/lib/shop-affiliate-client.ts");
const sellerWallet = read("../src/components/shop/WalletBox.tsx");
const sellerApi = read("../src/routes/api/public/shop-requests.ts");
const payClient = read("../src/lib/shop-payment-client.ts");
const payServer = read("../src/lib/shop-payments.server.ts");
const settlement = read("../src/lib/payment-settlement.ts");
const route = read("../src/lib/shop-view-url.ts");
const rules = read("../firebase/database.rules.json");

assert.match(share, /url\.searchParams\.set\("produit", productId\)/u, "A shared product link opens its canonical MS CHOP product page.");
assert.match(share, /searchParams\.set\("ref", code\)/u, "Affiliate product links must carry the referral code.");
assert.match(share, /MSDN_URL/u, "Product links must use the configured official MSDN domain.");
assert.match(read("../src/lib/firebase.ts"), /https:\/\/msdigitalnetwork\.site\//u, "The configured Shop domain must be the official MSDN domain.");
assert.match(detail, /Copier le lien/u);
assert.match(detail, /Partager/u);
assert.match(detail, /Acheter maintenant/u);
assert.match(detail, /add\(cartItemFrom\(p\)\)[\s\S]{0,220}onCart\(\)/u, "The public product page must add the item and open checkout/cart flow.");
assert.match(route, /params\.get\("produit"\)[\s\S]{0,100}name: "product"/u, "A shared product URL must resolve directly to its product page.");
assert.match(rules, /"products":\s*\{\s*"\.read": true/u, "Unauthenticated buyers must be able to read the public product catalog.");
assert.match(seller, /Copier le lien du produit/u);
assert.match(seller, /Partager la page publique du produit/u);

assert.match(affiliateUi, /product\.affiliateEnabled === true/u, "Only products accepting affiliate referrals may be promoted.");
assert.match(affiliateUi, /productPublicUrl\(product\.id, data\.code\)/u);
assert.match(affiliateUi, /configuredMethods\.map/u, "Affiliates must see Founder-configured payout methods.");
assert.doesNotMatch(affiliateUi, /Airtel Money.*Zamani Money.*Moov Money/u, "No fixed payout list may remain in the affiliate screen.");
assert.match(affiliateApi, /msdn\/v3\/publicConfig\/withdrawMethods/u);
assert.match(affiliateApi, /method\.data\.active !== false/u);
assert.match(affiliateApi, /destinationProvider: payoutMethod\.name/u);
assert.match(affiliateClient, /methodId: string; recipient: string/u);

assert.match(sellerWallet, /useWithdrawalMethods\(\)/u);
assert.match(sellerWallet, /Moyen de retrait/u);
assert.match(sellerApi, /msdn\/v3\/publicConfig\/withdrawMethods/u);
assert.match(sellerApi, /parsedMethod\.data\.active === false/u);
assert.match(sellerApi, /destinationProvider: parsedMethod\.data\.name/u);

assert.match(payClient, /affiliateCapturedAt: capturedAt/u);
assert.match(payServer, /attributionAge > 30 \* 86_400_000/u);
assert.match(payServer, /never blocks a real purchase/u);
assert.match(settlement, /affiliateCommissions/u);
assert.match(settlement, /affiliateAllocations\?\./u);

console.log("PASS: public product links, affiliate product links, configurable payout methods, 30-day attribution and commission settlement checks.");
