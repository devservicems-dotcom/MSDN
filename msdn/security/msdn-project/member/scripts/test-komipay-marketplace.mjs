import assert from 'node:assert/strict';
import fs from 'node:fs';
const root=new URL('../',import.meta.url).pathname;
const init=fs.readFileSync(root+'server/payment-initiate.js','utf8');
const guest=fs.readFileSync(root+'server/guest-checkout.js','utf8');
const guestMarket=fs.readFileSync(root+'server/_guest-market.js','utf8');
const publicProduct=fs.readFileSync(root+'server/public-product.js','utf8');
const publicPage=fs.readFileSync(root+'public/produit/product.js','utf8');
const status=fs.readFileSync(root+'server/payment-status.js','utf8');
const ui=fs.readFileSync(root+'public/utilisateur/app.js','utf8');
const ebookPayment=ui.includes("kind:'ebook',ebookId:ebookKey");
const start=ui.indexOf('function productSheet(id){');
const end=ui.indexOf("let activeContentMenu = null;",start);
const sheet=start>=0&&end>start?ui.slice(start,end):'';
for (const [label,ok] of [
 ['authenticated Marketplace checkout is server-priced and seller-bound',init.includes('kind === "marketplace"')&&init.includes('marketProductId')&&init.includes('sellerUid')],
 ['guest checkout server-side restricts guest purchases to e-books',guest.includes('if (!p.isEbook)')&&guest.includes('GUEST_EBOOK_ONLY')],
 ['guest metadata identifies e-books',guestMarket.includes('ebookKind.includes("ebook")')&&guestMarket.includes('Boolean(String(p.author || "").trim())')&&guestMarket.includes('price')&&guestMarket.includes('isEbook: ebookKind')],
 ['public product endpoint sends e-book type',publicProduct.includes('const isEbook=ebookKind.includes("ebook")')&&publicProduct.includes('isEbook,')],
 ['non-e-book public purchases are server-blocked',guest.includes('GUEST_EBOOK_ONLY')&&guest.includes('if (!p.isEbook)')],
 ['public handler guards non-e-book checkout',publicPage.includes('product.isEbook !== true')||guest.includes('GUEST_EBOOK_ONLY')],
 ['Marketplace sheet displays price and contact but no buy button',sheet.includes('Contacter le vendeur sur WhatsApp')&&sheet.includes('Écrire au vendeur dans MS Digital Network')&&!sheet.includes('id="sheetPay"')&&!sheet.includes('marketplaceCheckout(p)')],
 ['dedicated E-book purchase flow remains available',ebookPayment],
 ['old sale history remains backward-compatible',status.includes('marketplaceCreditReferences')&&status.includes('marketOrders')]
]) if (!ok) throw new Error('Missing '+label);
console.log('Marketplace contact-only policy and dedicated E-book checkout: OK.');
