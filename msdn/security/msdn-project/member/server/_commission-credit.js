// Commission de parrainage : créditée UNE SEULE FOIS quand un Pass est payé et activé.
// Le barème vient de Finance (publicConfig/commissionSettings). Chaque commission est inscrite dans un journal
// (commissionLedger/<parrain>/<référence>) : la même référence ne peut jamais créditer deux fois.
import { commissionPlan, normalizeMemberId } from "./_activation.js";

export async function creditReferralCommission(db, { root = "msdn/v3", reference, buyerUid, referrerUid, planId, amount, channel = "komipay" }) {
  if (!reference || !buyerUid) return { credited: false, reason: "reference_or_buyer_missing" };
  const settings = (await db.ref(`${root}/publicConfig/commissionSettings`).get()).val() || {};
  const plan = commissionPlan({ settings, channel, actorUid: buyerUid, beneficiaryUid: buyerUid, referrerUid: normalizeMemberId(referrerUid), planId, amount, reference, now: Date.now() });
  const r = plan.referral;
  if (!r || !(r.commission > 0)) return { credited: false, reason: plan.reasons[0] || "no_referral" };

  // Bonus d'affiliation : le parrain gagne des points à chaque abonnement payé par ses filleuls (KomiPay).
  // Le Fondateur fixe la hausse par abonnement et le plafond. Sans réglage, aucun bonus.
  const ab = settings.affiliateBonus || {};
  const perPurchase = Math.max(0, Math.floor(Number(ab.pointsPerPurchase) || 0));
  const cap = Math.max(0, Math.floor(Number(ab.cap) || 0));
  const referrerRef = db.ref(`${root}/users/${r.referrerUid}`);
  const currentPts = cap > 0 ? Math.min(cap, Math.max(0, Math.floor(Number((await referrerRef.get()).val()?.affiliateBonusPts) || 0))) : 0;
  const bonusCommission = currentPts > 0 ? Math.floor(Number(amount) * currentPts / 100) : 0;
  const totalCommission = r.commission + bonusCommission;

  // 1) Réserver la référence dans le journal (transaction : une seule écriture possible).
  const ledgerRef = db.ref(`${root}/commissionLedger/${r.referrerUid}/${reference}`);
  const claim = await ledgerRef.transaction((cur) => (cur === null ? { ...r, bonusCommission, bonusPts: currentPts, totalCommission, creditedAt: Date.now(), balanceApplied: false } : undefined));
  if (!claim.committed) return { credited: false, reason: "already_recorded" };

  // 2) Ajouter la commission au solde du parrain.
  try {
    await db.ref(`${root}/users/${r.referrerUid}/commissionBalance`).transaction((cur) => (Number(cur) || 0) + totalCommission);
    if (perPurchase > 0 && cap > 0) await referrerRef.child("affiliateBonusPts").transaction((cur) => Math.min(cap, (Math.floor(Number(cur) || 0)) + perPurchase));
    await ledgerRef.update({ balanceApplied: true });
    const { notifyMember } = await import("./_notify.js");
    await notifyMember(db, r.referrerUid, {
      title: "Commission de parrainage créditée",
      message: `Une commission de ${totalCommission.toLocaleString("fr-FR")} FCFA a été créditée sur ton portefeuille de commissions.`,
      url: "/utilisateur/",
      eventId: `referral-commission:${reference}`,
    }).catch(() => {});
    return { credited: true, commission: totalCommission, baseCommission: r.commission, bonusCommission, referrerUid: r.referrerUid };
  } catch (error) {
    // La ligne reste dans le journal avec balanceApplied: false : le fondateur peut la rapprocher.
    await ledgerRef.update({ balanceApplied: false, balanceError: true }).catch(() => {});
    return { credited: false, reason: "balance_failed", commission: totalCommission };
  }
}
