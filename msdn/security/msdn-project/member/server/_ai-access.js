// L’accès IA est inclus dans l’espace Partenaire actif : aucun achat IA séparé.
export function aiAccessFor(profile = {}, now = Date.now()) {
  const partner = profile?.partnerPlan && typeof profile.partnerPlan === 'object' ? profile.partnerPlan : {};
  const expiresAt = Number(partner.expiresAt || profile?.partnerExpiresAt || 0);
  const approved = profile?.partnerStatus === 'approved' || profile?.partnerApproved === true;
  const vipActive = profile?.planStatus === 'active' && String(profile?.planId || profile?.planName || '').toLowerCase().includes('vip');
  const active = vipActive && approved && partner.status === 'active' && expiresAt > now;
  return active
    ? { active: true, type: 'partner', dailyLimit: Infinity, expiresAt, label: 'Inclus avec ton accès Partenaire' }
    : { active: false, type: '', dailyLimit: 0, expiresAt, label: 'Pass VIP et abonnement Partenaire actif requis' };
}

export async function reserveAiRequest(db, uid, profile, now = Date.now()) {
  const access = aiAccessFor(profile, now);
  if (!access.active) return { ok: false, access };
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Niamey', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(now));
  const dateParts = Object.fromEntries(parts.map(part => [part.type, part.value]));
  const day = `${dateParts.year}${dateParts.month}${dateParts.day}`;
  const ref = db.ref(`msdn/v3/aiUsage/${uid}/${day}`);
  const tx = await ref.transaction(current => Math.max(0, Number(current) || 0) + 1);
  return { ok: tx.committed, access, ref, day, used: Number(tx.snapshot?.val()) || 0, remaining: null };
}

export async function refundAiRequest(reservation) {
  if (!reservation?.ok || !reservation.ref) return;
  try { await reservation.ref.transaction(current => current === null ? current : Math.max(0, (Number(current) || 0) - 1)); } catch { /* Best effort refund. */ }
}
