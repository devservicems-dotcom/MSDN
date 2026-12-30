// Câblage de la revue des retraits : formulaire, clés de données, case de confirmation et action serveur doivent correspondre.
import assert from 'node:assert/strict';
import fs from 'node:fs';
const js = fs.readFileSync('public/fondateur/assets/js/app.js', 'utf8');
const ops = fs.readFileSync('server/founder/msdn-operations.mjs', 'utf8');
const i = js.indexOf('function withdrawReviewModal');
assert.ok(i > 0, 'modale de retrait présente');
const modal = js.slice(i, js.indexOf('\n}\n', i));
assert.match(modal, /id="withdrawal-review-form"/);
assert.match(modal, /data-ref="\$\{escapeHtml\(withdrawalId\)\}"/, 'identifiant du retrait porté par data-ref');
assert.match(modal, /name="confirmAction"/, 'case de confirmation nommée confirmAction');
const branch = js.slice(js.indexOf("form.id === 'withdrawal-review-form'"), js.indexOf("} else if (form.id === ", js.indexOf("form.id === 'withdrawal-review-form'") + 30));
assert.match(branch, /withdrawalId: form\.dataset\.ref/, 'la soumission lit data-ref');
assert.match(branch, /fd\.get\('confirmAction'\)/, 'la soumission lit confirmAction');
assert.match(branch, /action: 'withdrawal-review'/);
assert.match(ops, /withdrawal-review/, 'action serveur présente');
assert.match(ops, /async function withdrawalReview/, 'gestionnaire serveur présent');
console.log('test-withdrawal-review-wiring: OK');
