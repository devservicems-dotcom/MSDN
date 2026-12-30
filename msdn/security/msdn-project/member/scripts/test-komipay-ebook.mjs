import fs from 'node:fs';
import assert from 'node:assert/strict';
const init=fs.readFileSync(new URL('../server/payment-initiate.js',import.meta.url),'utf8');
const status=fs.readFileSync(new URL('../server/payment-status.js',import.meta.url),'utf8');
const ui=fs.readFileSync(new URL('../public/utilisateur/app.js',import.meta.url),'utf8');
for(const [label,ok] of [
 ['ebook purchase kind',init.includes('kind === "ebook"')],
 ['server-priced ebook',init.includes('Math.round(Number(ebook.price))')],
 ['ebook id bound to order',init.includes('ebookId: isEbook ? ebookId : undefined')],
 ['ebook supports active MoneyFusion and KomiPay mobile channels',init.includes('["moneyfusion", "nita_transfert", "amana_transfert"]')],
 ['pending order scoped by purchase purpose and ebook id',init.includes('o.purpose === intendedPurpose')&&init.includes('String(o.ebookId || "") === ebookId')],
 ['KomiPay status entitlement',status.includes('order.purpose==="ebook"')&&status.includes('ebookPurchases/${ebookId}')],
 ['ebook dynamically loads available payment methods',ui.includes("body:JSON.stringify({checkMethods:true})")&&ui.includes("data.methods[code]===true")],
 ['buyer can re-open purchased file',ui.includes("ebookPurchases/'+ebookKey")&&ui.includes('downloadEbookPdf(ebookKey,b.title)')],
]) if(!ok) throw new Error(`Missing ${label}`);
if(!ui.includes('id="ebMethod"')||!ui.includes('id="ebCardPortalFrame"')||!ui.includes('nita_transfert:\'MyNITA')) throw new Error('Le checkout doit utiliser les méthodes disponibles et garder les éléments du parcours de paiement sécurisé.');
if(!status.includes('sendWithMemberGmail')||!status.includes('emailDelivery')) throw new Error('L’e-mail de livraison doit être envoyé après confirmation.');
const {verifyCardAmount}=await import('../server/payment-status.js');
assert.deepEqual(verifyCardAmount({dataTransaction:{montant_total:5000}},5000),{ok:true,reason:'matched',expected:5000,reported:5000});
assert.deepEqual(verifyCardAmount({data:{dataTransaction:{montant_total:'5000'}}},5000),{ok:true,reason:'matched',expected:5000,reported:5000});
for(const [label,payload] of [
 ['missing amount',{}],
 ['null amount',{dataTransaction:{montant_total:null}}],
 ['non-numeric amount',{dataTransaction:{montant_total:'paid'}}],
 ['fractional amount',{dataTransaction:{montant_total:'5000.5'}}],
]) assert.equal(verifyCardAmount(payload,5000).ok,false,`A card payment with ${label} must remain unverified`);
const mismatch=verifyCardAmount({dataTransaction:{montant_total:4999}},5000);
assert.equal(mismatch.reason,'amount_mismatch');
assert.equal(mismatch.ok,false);
assert.equal(verifyCardAmount({dataTransaction:{montant_total:5000}},0).reason,'expected_amount_invalid');
console.log('E-book MSDN : méthodes actives, livraison, contrôle de montant carte fail-closed : OK.');
