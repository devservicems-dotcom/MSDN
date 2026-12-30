const ROOT = 'msdn/v3';
const PLAN_RANK = Object.freeze({ starter: 1, vip: 2 });

const fail = (message, statusCode = 422) => {
  throw Object.assign(new Error(message), { statusCode });
};
const asObject = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
const uidPattern = /^[A-Za-z0-9_-]{8,128}$/;

function planIsInactive(plan) {
  const active = String(plan?.active ?? '').trim().toLowerCase();
  const status = String(plan?.status ?? '').trim().toLowerCase();
  return plan?.active === false
    || ['no', 'false', '0', 'inactive', 'disabled'].includes(active)
    || ['inactive', 'disabled', 'paused', 'archived', 'draft', 'suspended'].includes(status);
}

function planLifetime(plan) {
  return plan?.lifetime === true || ['true', 'yes', '1'].includes(String(plan?.lifetime ?? '').trim().toLowerCase());
}

function planDurationDays(plan) {
  const value = Number(plan?.durationDays ?? plan?.validityDays ?? plan?.days ?? 0);
  return Number.isSafeInteger(value) && value > 0 && value <= 3650 ? value : 0;
}

/**
 * Pure policy builder: a manual founder grant is a profile-access override,
 * never a payment, wallet credit, or payment-order mutation.
 */
export function buildMemberPlanPatch({ mode, uid, planId, plan, profile, actorUid, now = Date.now() }) {
  if (!uidPattern.test(String(uid || ''))) fail('Identifiant membre invalide.');
  if (!['grant', 'revoke'].includes(mode)) fail('Action inconnue. Choisis donner ou retirer l’accès.');
  if (!Number.isSafeInteger(Number(now)) || Number(now) <= 0) fail('Horodatage invalide.');
  if (!uidPattern.test(String(actorUid || ''))) fail('Session Fondateur invalide.');
  if (profile?.banned === true) fail('Ce compte est suspendu. Son accès ne peut pas être modifié.', 403);

  if (mode === 'revoke') {
    return {
      planStatus: 'inactive',
      subscriptionStatus: 'inactive',
      planId: null,
      planName: null,
      passName: null,
      planAccess: null,
      planExpiresAt: null,
      subscriptionExpiresAt: null,
      planLifetime: null,
      planGrantedAt: null,
      planGrantedBy: null,
      planGrantSource: null,
      planRevokedAt: Number(now),
      planRevokedBy: String(actorUid)
    };
  }

  const normalizedPlanId = String(planId || '').trim().toLowerCase();
  if (!Object.hasOwn(PLAN_RANK, normalizedPlanId)) fail('Offre inconnue. Seuls les Pass Starter et VIP sont disponibles.');
  if (!plan || String(plan.id || normalizedPlanId).toLowerCase() !== normalizedPlanId) fail('Cette offre n’est pas configurée dans MSDN.', 404);
  if (planIsInactive(plan)) fail('Cette offre est désactivée. Active-la avant de donner l’accès.');
  if (profile?.planStatus === 'active') {
    const currentRank = PLAN_RANK[String(profile.planId || profile.planName || '').toLowerCase()] || 0;
    if (currentRank > PLAN_RANK[normalizedPlanId]) {
      fail('Le membre possède déjà un Pass supérieur. Aucun déclassement automatique n’a été appliqué.', 409);
    }
  }

  const lifetime = planLifetime(plan);
  const days = lifetime ? 0 : planDurationDays(plan);
  if (!lifetime && !days) fail('La durée de cette offre n’est pas définie. Configure une durée valide ou marque le Pass comme valable à vie.');

  const expiresAt = lifetime ? null : Number(now) + days * 24 * 60 * 60 * 1000;
  return {
    planId: normalizedPlanId,
    planName: String(plan.name || normalizedPlanId.toUpperCase()).trim().slice(0, 80),
    passName: String(plan.name || normalizedPlanId.toUpperCase()).trim().slice(0, 80),
    planStatus: 'active',
    subscriptionStatus: 'active',
    planAccess: Array.isArray(plan.access) ? [...new Set(plan.access.filter(x => typeof x === 'string').map(x => x.slice(0, 60)))].slice(0, 40) : null,
    planLifetime: lifetime,
    planExpiresAt: expiresAt,
    subscriptionExpiresAt: expiresAt,
    passActivatedAt: Number(now),
    planGrantedAt: Number(now),
    planGrantedBy: String(actorUid),
    planGrantSource: 'founder_manual',
    planRevokedAt: null,
    planRevokedBy: null
  };
}

/**
 * Manual access control for the Founder Center.
 * Writes the canonical msdn/v3 profile and mirrors the legacy profile only
 * when it already exists. No payment request, wallet, balance or commission
 * record is read or modified.
 */
export async function setMemberPlan(db, actorUid, body = {}) {
  const uid = String(body.uid || '').trim();
  if (!uidPattern.test(uid)) fail('Identifiant membre invalide.');

  const mode = String(body.mode || '').trim().toLowerCase();
  if (!['grant', 'revoke'].includes(mode)) fail('Action inconnue.');

  const versionedUserRef = db.ref(`${ROOT}/users/${uid}`);
  const legacyUserRef = db.ref(`users/${uid}`);
  const plansVersionedRef = db.ref(`${ROOT}/publicConfig/passPlans`);
  const plansLegacyRef = db.ref('publicConfig/passPlans');

  const [versionedUserSnap, legacyUserSnap] = await Promise.all([
    versionedUserRef.once('value'),
    legacyUserRef.once('value')
  ]);
  const profile = { ...asObject(legacyUserSnap.val()), ...asObject(versionedUserSnap.val()) };
  if (!versionedUserSnap.exists() && !legacyUserSnap.exists()) fail('Aucun membre ne correspond à cet identifiant.', 404);

  let plan = null;
  let selectedPlanId = '';
  if (mode === 'grant') {
    selectedPlanId = String(body.planId || '').trim().toLowerCase();
    if (!Object.hasOwn(PLAN_RANK, selectedPlanId)) fail('Choisis une offre Starter ou VIP.');
    const [versionedPlansSnap, legacyPlansSnap] = await Promise.all([
      plansVersionedRef.once('value'),
      plansLegacyRef.once('value')
    ]);
    const plans = { ...asObject(legacyPlansSnap.val()), ...asObject(versionedPlansSnap.val()) };
    plan = asObject(plans[selectedPlanId]);
    if (!Object.keys(plan).length) fail('Cette offre n’existe pas dans le catalogue MSDN.', 404);
    plan.id = selectedPlanId;
  }

  const now = Date.now();
  const patch = buildMemberPlanPatch({ mode, uid, planId: selectedPlanId, plan, profile, actorUid, now });
  // One root-level multi-location update keeps both schema mirrors in sync atomically.
  const updates = {};
  if (versionedUserSnap.exists()) {
    for (const [key, value] of Object.entries(patch)) updates[`${ROOT}/users/${uid}/${key}`] = value;
  } else {
    // Preserve the full legacy profile when promoting it to the canonical path.
    updates[`${ROOT}/users/${uid}`] = { ...profile, ...patch };
  }
  if (legacyUserSnap.exists()) {
    for (const [key, value] of Object.entries(patch)) updates[`users/${uid}/${key}`] = value;
  }
  await db.ref().update(updates);

  return {
    mode,
    uid,
    planId: mode === 'grant' ? selectedPlanId : '',
    lifetime: mode === 'grant' ? patch.planLifetime === true : false,
    expiresAt: mode === 'grant' ? patch.planExpiresAt : null,
    message: mode === 'grant'
      ? `Accès ${String(plan.name || selectedPlanId).toUpperCase()} accordé au membre. Aucun paiement ni solde n’a été modifié.`
      : 'Accès au Pass retiré. Les paiements, gains et données du compte ont été conservés.'
  };
}
