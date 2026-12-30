import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { walletTotals, debitWalletWithdrawalAtSubmit, refundWalletWithdrawalAtSubmit } from '../server/_wallet-balance.js';

const app = readFileSync(new URL('../public/utilisateur/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/msdn-finalisation-20261222.css', import.meta.url), 'utf8');
const start = app.indexOf('<section class="bal-card">');
assert.notEqual(start, -1, 'Carte solde accueil trouvée');
const end = app.indexOf('</section>', start);
assert.notEqual(end, -1, 'Carte solde accueil fermée');
const card = app.slice(start, end);
assert.match(card, /MON SOLDE RETIRABLE/);
assert.match(card, /data-count="'\+wdStats\(\)\.free\+'/);
assert.match(card, /fmt\(wdStats\(\)\.free\)/);
assert.doesNotMatch(card, /Number\(profile\?\.balance\)/, 'Le total brut ne doit plus être présenté comme retirable.');

const computed = walletTotals({ balance: 10000, taskBalance: 5000, withdrawalReserved: 2000, lockedBalance: 1000 });
assert.equal(computed.total, 15000);
assert.equal(computed.free, 12000, 'Le solde affiché retranche réservations et montants bloqués.');
assert.equal(walletTotals({ balance: 500, withdrawalReserved: 900 }).free, 0, 'Le solde retirable ne peut pas devenir négatif.');

const original = { balance: 10000, taskBalance: 5000, withdrawalReserved: 2000 };
const debited = debitWalletWithdrawalAtSubmit(original, 3000, 'home-display-regression', 1000);
assert.ok(debited);
assert.equal(walletTotals(debited.profile).free, 10000);
const refunded = refundWalletWithdrawalAtSubmit(debited.profile, 'home-display-regression', 2000);
assert.equal(walletTotals(refunded).free, 13000);
assert.equal(refundWalletWithdrawalAtSubmit(refunded, 'home-display-regression'), null, 'Pas de double remboursement.');

assert.match(css, /\.hm-grid \.hm-c\s*\{[^}]*aspect-ratio:\s*auto/i);
assert.match(css, /\.hm-grid \.hm-c b\s*\{[^}]*white-space:\s*normal/i);
assert.match(css, /\.hm-hello b\s*\{[^}]*-webkit-line-clamp:\s*2/i);
assert.match(css, /mobile-bottom-nav:not\(\.has-partner-tasks\).*small\s*\{[^}]*text-overflow:\s*clip/i);
console.log('Accueil mobile : libellé cohérent avec le solde disponible, écritures débit/remboursement intactes, textes des cartes non rognés : OK');
