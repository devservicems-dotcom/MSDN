// Source unique de vérité pour les fonctions strictement réservées aux Partenaires.
// Certains anciens profils enregistrent les dates en secondes Unix, les nouveaux en millisecondes.
export function partnerExpiryMs(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return n < 1e12 ? n * 1000 : n;
}

export function isActivePartner(profile, now = Date.now()) {
  const p = profile && typeof profile === "object" ? profile : {};
  const partner = p.partnerPlan && typeof p.partnerPlan === "object" ? p.partnerPlan : {};
  const plan = String(p.planId || p.planName || "");
  const approved = p.partnerStatus === "approved" || p.partnerApproved === true;
  const modern = partner.status === "active" && partnerExpiryMs(partner.expiresAt) > now;
  const legacy = p.partnerApproved === true && partnerExpiryMs(p.partnerExpiresAt) > now;
  return p.banned !== true && String(p.planStatus || "").toLowerCase() === "active" && /vip/i.test(plan) && approved && (modern || legacy);
}
