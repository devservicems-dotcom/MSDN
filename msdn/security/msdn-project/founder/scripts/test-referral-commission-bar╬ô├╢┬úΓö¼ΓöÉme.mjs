import assert from 'node:assert/strict';
import { computeReferralCommission, referralFixedFor } from '../server/_activation.js';
const cases = [
  ['starter', 2000, 1000],
  ['vip', 5000, 2000],
  ['partner', 4000, 2500],
  ['Partenaire', 4000, 2500],
];
for (const [plan, amount, expected] of cases) {
  assert.equal(computeReferralCommission(plan, amount), expected, `${plan}: commission incorrecte`);
  assert.equal(referralFixedFor(plan), expected, `${plan}: barème fixe incorrect`);
}
console.log('MSDN commissions : Starter 1 000 F, VIP 2 000 F, Partenaire 2 500 F — OK');
