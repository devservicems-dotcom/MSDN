import assert from 'node:assert/strict';
import fs from 'node:fs';
const ui = fs.readFileSync(new URL('../public/utilisateur/app.js', import.meta.url), 'utf8');
const product = fs.readFileSync(new URL('../server/product-publish.js', import.meta.url), 'utf8');
const ebook = fs.readFileSync(new URL('../server/ebook-publish.js', import.meta.url), 'utf8');
const chariow = fs.readFileSync(new URL('../server/my-chariow.js', import.meta.url), 'utf8');

assert.match(ui, /'E-books':1/);
assert.match(ui, /\$\{memberRank\(\)>=2\?\`<form id="productForm"/);
assert.match(ui, /Pass VIP actif est requis pour publier un produit/);
assert.match(ui, /if\(memberRank\(\)<2\)return notify\('Le Pass VIP actif est requis pour publier un produit Marketplace/);
assert.match(ui, /if\(memberRank\(\)<2\)return notify\('Le Pass VIP actif est requis pour ajouter un e-book Chariow/);
assert.match(ui, /if\(memberRank\(\)<2\)\{form\.hidden=true;paintStatus\(d\)/);
assert.match(product, /VIP_REQUIRED/);
assert.match(ebook, /Pass VIP actif est requis/);
assert.match(chariow, /VIP_REQUIRED/);
console.log('Starter UI: e-books browseable, add forms hidden; Marketplace browseable, publish form VIP-only; Chariow import VIP-only.');
