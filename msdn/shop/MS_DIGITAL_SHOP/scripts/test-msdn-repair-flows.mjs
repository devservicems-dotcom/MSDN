import assert from "node:assert/strict";
import fs from "node:fs";

const read = (file) => fs.readFileSync(new URL(file, import.meta.url), "utf8");
const catalog = read("../src/components/shop/Catalog.tsx");
const app = read("../src/components/shop/ShopApp.tsx");
const community = read("../src/components/shop/CommunityViews.tsx");
const seller = read("../src/components/shop/SellerSpace.tsx");
const sync = read("../src/routes/api/public/shop-sync.ts");
const notify = read("../src/routes/api/public/shop-notify.ts");
const notifyClient = read("../src/lib/shop-notify-client.ts");
const settle = read("../src/lib/payment-settlement.ts");
const paymentClient = read("../src/lib/shop-payment-client.ts");
const modal = read("../src/components/shop/PaymentModal3DS.tsx");

assert.doesNotMatch(catalog, /Boutiques\s*\n\s*<SectionTitle|<StoresPreview|usePublishedStores\(\)\s*;\s*const \{ stores/, "la page d’accueil ne présente plus de liste de boutiques");
assert.match(app, /name:\s*"stores"\s*\}\s*,\s*label:\s*"Boutiques"/, "les boutiques restent accessibles par la rubrique dédiée");
assert.match(community, /items-center justify-start gap-2[\s\S]{0,180}text-center/, "les cartes boutiques sont centrées");
assert.match(community, /store-logo mx-auto h-16 w-16/, "le logo de boutique est centré et de taille uniforme");
assert.match(community, /store-profile-logo-ring[\s\S]{0,700}className="store-logo h-full w-full"/, "le logo est centré dans un cercle fixe sur la page de chaque boutique");
assert.match(community, /aria-label=\{`Logo de \$\{store\.name\}`\}/, "le cercle du logo est accessible et associé au nom de la boutique");
assert.match(seller, /marketplace: product\?\.type === "ebook" \? false/, "un e-book existant n’est plus redirigé par défaut vers Marketplace");
assert.match(seller, /ebooks: product\?\.destinations\.ebooks === true \|\| \(\(product\?\.type \?\? store\.categories\[0\] \?\? "ebook"\) === "ebook"\)/, "les e-books sont proposés par défaut à la bibliothèque MSDN");
assert.match(seller, /marketplace: f\.marketplace && f\.type !== "ebook"/, "un e-book ne peut pas être publié sur Marketplace depuis le formulaire");
assert.match(sync, /productType !== "ebook"[\s\S]{0,200}product\.destinations\.marketplace/, "le serveur retire les anciennes entrées Marketplace d’un e-book");
assert.match(sync, /paymentProvider: "ms-chop"[\s\S]{0,250}shopProductId: product\.id/, "le catalogue d’e-books pointe vers MS Digital Shop");
assert.doesNotMatch(sync, /fileUrl:\s*product\./, "le PDF privé n’est jamais copié dans le catalogue public MSDN");
assert.match(notify, /promotion_published[\s\S]{0,900}shop\/favorites/, "les promotions sont notifiées aux membres ayant mis le produit en favori");
assert.match(notifyClient, /notifyPromotion/, "le client peut déclencher l’alerte de promotion");
assert.match(seller, /notifyEvent\("product_published"\)/, "la publication d’un produit crée une notification au vendeur");
assert.match(settle, /Nouvelle vente confirmée/, "le vendeur reçoit une notification après confirmation réelle d’une vente");
assert.match(settle, /Paiement confirmé/, "l’acheteur reçoit une notification après confirmation réelle du paiement");
assert.match(paymentClient, /redirectPortalAuth: z\.string\(\)\.exactOptional\(\)/, "la réponse de paiement accepte le lien 3-D Secure / OTP");
assert.match(paymentClient, /referenceExterne: z\.string\(\)\.exactOptional\(\)/, "la référence externe du paiement est conservée");
assert.match(modal, /Référence MSDN[\s\S]{0,500}Référence KomiPay/, "les références MSDN et KomiPay sont visibles dans le parcours 3-D Secure");
assert.match(modal, /KomiPay n’a pas encore transmis la page du code OTP/, "l’absence de lien OTP est expliquée sans inventer un lien");

console.log("MSDN Shop repair flows: OK (boutiques, e-books, paiements et notifications)");
