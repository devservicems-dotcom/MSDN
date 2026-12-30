// Règles pures du Diffuseur (aucune I/O, testables sans réseau).
// Montants en demi-FCFA (entiers) : 1,5 FCFA = 3 demi-FCFA, sans arrondi.
export const TIERS = Object.freeze({ STARTER: 'starter', VIP: 'vip', PARTNER: 'partner' });

export const RATE_HALF_FCFA_PER_VIEW = Object.freeze({
  [TIERS.STARTER]: 3, // 1,5 FCFA
  [TIERS.VIP]: 6,     // 3 FCFA
  [TIERS.PARTNER]: 8  // 4 FCFA
});

export function rateFor(tier, { hasActiveVip = false } = {}) {
  if (!(tier in RATE_HALF_FCFA_PER_VIEW)) throw new Error('Abonnement inconnu');
  if (tier === TIERS.PARTNER && !hasActiveVip) {
    throw new Error('Le tarif Partenaire exige un VIP actif');
  }
  return RATE_HALF_FCFA_PER_VIEW[tier];
}

// Gain d'un lot de vues validées, en demi-FCFA (entier).
export function earningsHalfFcfa(verifiedViews, rate) {
  if (!Number.isInteger(verifiedViews) || verifiedViews < 0) throw new Error('Nombre de vues invalide');
  return verifiedViews * rate;
}

// Clé anti-doublon : même lien (sans paramètres de suivi, sans slash final) = même preuve.
export function proofKey(url) {
  const u = new URL(String(url).trim());
  u.search = ''; u.hash = '';
  return (u.hostname.toLowerCase() + u.pathname.replace(/\/+$/, '')).toLowerCase();
}

// Vérifie que le gain ne dépasse pas le budget (en demi-FCFA).
export function assertWithinBudget({ budgetHalfFcfa, spentHalfFcfa, addHalfFcfa }) {
  if (spentHalfFcfa + addHalfFcfa > budgetHalfFcfa) throw new Error('Budget de la campagne dépassé');
  return spentHalfFcfa + addHalfFcfa;
}

// Enregistre une validation humaine : vues déclarées et vérifiées séparées, trace d'audit obligatoire.
export function recordValidation(campaign, { proofUrl, declaredViews, verifiedViews, tier, hasActiveVip, validatorId, note }) {
  if (!validatorId) throw new Error('Validateur requis (validation humaine)');
  if (verifiedViews > declaredViews) throw new Error('Vues vérifiées supérieures aux vues déclarées');
  const key = proofKey(proofUrl);
  if (campaign.proofs.some((p) => p.key === key)) throw new Error('Preuve dupliquée');
  const rate = rateFor(tier, { hasActiveVip });
  const add = earningsHalfFcfa(verifiedViews, rate);
  const spent = assertWithinBudget({
    budgetHalfFcfa: campaign.budgetHalfFcfa, spentHalfFcfa: campaign.spentHalfFcfa, addHalfFcfa: add
  });
  const entry = { key, proofUrl, declaredViews, verifiedViews, tier, rate, earningsHalfFcfa: add, validatorId, note: note ?? '', at: campaign.clock() };
  return {
    ...campaign,
    spentHalfFcfa: spent,
    proofs: [...campaign.proofs, entry],
    audit: [...campaign.audit, { action: 'validate_proof', key, validatorId, at: entry.at }]
  };
}
