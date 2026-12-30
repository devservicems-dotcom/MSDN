import assert from 'node:assert/strict';
import fs from 'node:fs';
import { safeChariowCheckoutUrl } from '../server/_chariow-checkout-url.js';

const read = path => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
const checkout = read('../server/chariow-checkout.js');
const productPage = read('../public/produit/product.js');
const memberApp = read('../public/utilisateur/app.js');
const settings = read('../server/my-chariow.js');

const providerUrl = 'https://payments.gateway.example/checkout/abc123?country=NE&phone=123456789';
assert.equal(safeChariowCheckoutUrl(providerUrl), providerUrl, 'Une URL HTTPS de paiement tierce renvoyée par Chariow doit rester utilisable telle quelle.');
assert.equal(safeChariowCheckoutUrl('http://payments.gateway.example/checkout'), '', 'HTTP doit être refusé.');
assert.equal(safeChariowCheckoutUrl('https://user:pass@payments.gateway.example/checkout'), '', 'Les identifiants URL doivent être refusés.');
assert.equal(safeChariowCheckoutUrl('not a url'), '', 'Une URL mal formée doit être refusée.');

assert.match(checkout, /safeChariowCheckoutUrl\(x\?\.payment\?\.checkout_url\)/, 'Le Worker doit accepter le checkout_url HTTPS fourni par Chariow sans l’assimiler au domaine de la boutique.');
assert.match(checkout, /CHARIOW_SCOPE_CHECKOUT_WRITE/, 'Un scope checkout.write manquant doit être diagnostiqué explicitement.');
assert.match(productPage, /safeChariowCheckoutUrl\(j\.checkoutUrl\)\s*:\s*safeChariowUrl\(j\.url\)/, 'La fiche produit doit traiter les URL de paiement tierces différemment des URL de boutique.');
assert.match(memberApp, /const isPayment=data\.step==='payment',target=isPayment\?data\.checkoutUrl:data\.url/, 'L’espace Membres doit utiliser le checkout_url direct pour l’étape payment.');
assert.match(memberApp, /\(!isPayment&&!chariowHost&&!storeHostOk\)/, 'Une URL HTTPS tierce de checkout est permise pour l’étape payment, mais pas pour la boutique.');
assert.match(memberApp, /checkout\.write/);
assert.match(memberApp, /sales\.read/);
assert.match(settings, /checkout\.write/);
assert.match(settings, /sales\.read/);

console.log('Chariow checkout redirect: HTTPS tiers accepté sans altérer l’URL, HTTP/identifiants rejetés, les deux parcours et les scopes sont couverts.');
