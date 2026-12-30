import assert from 'node:assert/strict';
import fs from 'node:fs';
const status = fs.readFileSync(new URL('../server/payment-status.js', import.meta.url), 'utf8');
const page = fs.readFileSync(new URL('../public/utilisateur/paiement.js', import.meta.url), 'utf8');
assert.match(status, /referenceMissing:true,verificationAvailable:false/);
assert.match(status, /référence_transaction ni référence_externe exploitable/);
assert.match(status, /komipayStatusReference\(order\)/);
assert.doesNotMatch(status, /notre propre référence externe ne la remplace jamais/);
assert.match(page, /function stopTrackingPoll\(\)/);
assert.doesNotMatch(page, /order\?\.referenceMissing===true\|\|/, 'un ancien indicateur local ne bloque pas le contrôle serveur par référence externe');
assert.match(page, /data\.referenceMissing === true/);
// Le suivi est contrôlé toutes les 15 secondes, uniquement quand la page est visible (voir test-payment-resume-30m-ui).
assert.match(page, /document\.visibilityState==='visible'&&currentUser&&!checking\)verifyStatus\(\)\},15000\)/);
assert.match(page, /support@komipay\.com/);
assert.match(page, /tel:\+22780603030/);
assert.match(page, /À faire sans repayer/);
console.log('KomiPay missing-reference UX tests: OK');
