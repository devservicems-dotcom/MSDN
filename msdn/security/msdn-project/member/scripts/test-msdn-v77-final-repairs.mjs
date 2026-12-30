import fs from 'node:fs';
import assert from 'node:assert/strict';

const root = new URL('../', import.meta.url).pathname;
const app = fs.readFileSync(`${root}public/utilisateur/app.js`, 'utf8');
const index = fs.readFileSync(`${root}public/utilisateur/index.html`, 'utf8');
const css = fs.readFileSync(`${root}public/utilisateur/ui-repair-v77.css`, 'utf8');

assert.match(index, /ui-repair-v77\.css\?v=20261125-final-visual-repair-v77/);
assert.match(css, /#app \[hidden\], body \[hidden\] \{ display: none !important; \}/);
assert.match(css, /#app > \.side-scrim[^\n]*pointer-events: auto !important/);
assert.doesNotMatch(css, /side-scrim[^\n]*pointer-events: none/);
assert.match(app, /function walletDepositPanel\(\)/, 'la fonction héritée reste isolée');
assert.doesNotMatch(app.slice(app.indexOf('function walletPage(){'), app.indexOf('const WD_OPERATIONAL')), /depositForm|walletDepositPanel\(\)/, 'aucun formulaire de dépôt retiré ne doit être rendu');
assert.equal((app.match(/if\(\$\('#deleteReq'\)\)\$\('#deleteReq'\)\.onclick/g) || []).length, 1);
assert.match(app, /const card=code==='bank_card'/, 'le routage des anciens écrans carte est conservé sans affichage public');
console.log('MSDN V77 final repairs: OK');
