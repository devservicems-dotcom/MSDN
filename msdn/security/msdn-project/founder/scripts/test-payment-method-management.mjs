import fs from 'node:fs';
import assert from 'node:assert/strict';
const ui = fs.readFileSync('public/fondateur/assets/js/app.js', 'utf8');
const api = fs.readFileSync('server/founder/msdn-operations.mjs', 'utf8');
assert.match(ui, /\['moneyfusion','MoneyFusion'\]/);
assert.match(api, /'moneyfusion'\]/);
assert.match(api, /moneyfusion:'MoneyFusion'/);
assert.match(api, /if \(!owner\) return json\(\{ ok:false, message:'Seul le fondateur principal peut modifier les moyens de paiement.'/);
console.log('Founder payment methods: MoneyFusion toggle is visible and owner-authorized.');
