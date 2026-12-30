import assert from 'node:assert/strict';
import { rateFor, earningsHalfFcfa, proofKey, recordValidation, TIERS } from '../src/diffuseur/rules.mjs';

const clock = () => '2026-11-14T00:00:00Z';
const newCampaign = (budgetFcfa) => ({ budgetHalfFcfa: budgetFcfa * 2, spentHalfFcfa: 0, proofs: [], audit: [], clock });

// Tarifs exacts
assert.equal(earningsHalfFcfa(1, rateFor(TIERS.STARTER)), 3, '1 vue Starter = 1,5 FCFA');
assert.equal(earningsHalfFcfa(3, rateFor(TIERS.STARTER)) / 2, 4.5, '3 vues Starter = 4,5 FCFA sans erreur');
assert.equal(earningsHalfFcfa(1000, rateFor(TIERS.VIP)) / 2, 3000);
assert.equal(earningsHalfFcfa(1000, rateFor(TIERS.PARTNER, { hasActiveVip: true })) / 2, 4000);

// Partenaire réservé au VIP actif
assert.throws(() => rateFor(TIERS.PARTNER, { hasActiveVip: false }), /VIP actif/);
assert.equal(rateFor(TIERS.PARTNER, { hasActiveVip: true }), 8);

// Anti-doublon : paramètres de suivi et slash final ignorés
assert.equal(proofKey('https://TikTok.com/@a/video/1/?utm=x'), proofKey('https://tiktok.com/@a/video/1'));

// Validation : trace d'audit, vues séparées, budget
let c = recordValidation(newCampaign(1000), { proofUrl: 'https://x.com/p/1', declaredViews: 100, verifiedViews: 80, tier: TIERS.STARTER, hasActiveVip: false, validatorId: 'admin1' });
assert.equal(c.proofs[0].declaredViews, 100);
assert.equal(c.proofs[0].verifiedViews, 80);
assert.equal(c.audit.length, 1);
assert.throws(() => recordValidation(c, { proofUrl: 'https://x.com/p/1/?ref=2', declaredViews: 1, verifiedViews: 1, tier: TIERS.STARTER, validatorId: 'admin1' }), /dupliquée/);
assert.throws(() => recordValidation(newCampaign(1), { proofUrl: 'https://x.com/p/9', declaredViews: 10000, verifiedViews: 10000, tier: TIERS.VIP, validatorId: 'admin1' }), /Budget/);
assert.throws(() => recordValidation(newCampaign(10), { proofUrl: 'https://x.com/p/2', declaredViews: 5, verifiedViews: 9, tier: TIERS.STARTER, validatorId: 'a' }), /supérieures/);
assert.throws(() => recordValidation(newCampaign(10), { proofUrl: 'https://x.com/p/3', declaredViews: 5, verifiedViews: 5, tier: TIERS.STARTER }), /Validateur/);
console.log('test-diffuseur-rules: OK');
