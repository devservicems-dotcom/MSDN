// Logique pure des retraits (cahier §12) : statuts, transitions, frais, solde retirable.
// Aucun SDK ici : testé directement avec node --test.

export const WD_MIN = 2000;            // minimum de retrait (FCFA), identique à l'interface
export const WD_FEE_PCT = 10;          // frais de retrait en %, identique à l'interface
export const FOUNDER_UID = "8hq8VLvE3VXVPNANM6kyuWmw4k43";
// Statuts qui bloquent du solde (réservé) tant que le retrait n'est ni payé ni annulé.
export const RESERVED_STATUSES = ["submitted", "under_review", "approved"];
// Anciens statuts de l'application (avant cette version) : traités comme leurs équivalents.
const LEGACY = { pending: "submitted", paid: "paid", rejected: "rejected" };
const TRANSITIONS = {
  submitted: ["under_review", "approved", "rejected", "cancelled"],
  under_review: ["approved", "rejected", "cancelled"],
  approved: ["paid", "rejected"],
  paid: [],
  rejected: [],
  cancelled: [],
};
const ACTION_TO_STATUS = { review: "under_review", approve: "approved", reject: "rejected", pay: "paid", cancel: "cancelled" };

function fail(code, message, extra = {}) { return { ok: false, code, message, ...extra }; }

export function normStatus(s) {
  const v = String(s || "").toLowerCase();
  return LEGACY[v] || v;
}

export function canTransition(from, to) {
  return (TRANSITIONS[normStatus(from)] || []).includes(to);
}

export function isReserved(status) {
  return RESERVED_STATUSES.includes(normStatus(status));
}

// Frais : ceil(montant × 10 %), entier FCFA (même formule que l'interface).
export function feeOf(amount) {
  const a = Math.floor(Number(amount) || 0);
  return a > 0 ? Math.floor((a * WD_FEE_PCT + 99) / 100) : 0;
}

export function freeBalance(balance, reserved) {
  return Math.max(0, (Number(balance) || 0) - (Number(reserved) || 0));
}

export function validateSubmission({ amount, method, recipient, balance, reserved, minimum = WD_MIN }) {
  const a = Number(amount);
  const min = Number.isSafeInteger(minimum) && minimum > 0 ? minimum : WD_MIN;
  if (!Number.isSafeInteger(a) || a <= 0) return fail("AMOUNT_INVALID", "Montant invalide.");
  if (a < min) return fail("BELOW_MIN", `Le retrait minimum est de ${min} FCFA.`);
  if (!String(method || "").trim()) return fail("METHOD_REQUIRED", "Choisis un moyen de retrait.");
  if (!String(recipient || "").trim()) return fail("RECIPIENT_REQUIRED", "Indique le numéro ou le compte bénéficiaire.");
  const free = freeBalance(balance, reserved);
  if (a > free) return fail("ABOVE_FREE", `Montant supérieur à ton solde retirable (${free} FCFA).`, { free });
  return { ok: true, amount: a, minimum: min, fee: feeOf(a), net: a - feeOf(a), free };
}

// Vérifie une action fondateur sur un retrait existant. Ne fait aucune écriture.
export function validateReview({ action, status, reason, reference }) {
  const to = ACTION_TO_STATUS[action];
  if (!to) return fail("ACTION_INVALID", "Action inconnue.");
  if (!canTransition(status, to)) return fail("BAD_TRANSITION", `Passage de « ${normStatus(status) || "inconnu"} » à « ${to} » impossible.`);
  if (to === "rejected" && !String(reason || "").trim()) return fail("REASON_REQUIRED", "Un motif de refus est obligatoire.");
  if (to === "paid" && !String(reference || "").trim()) return fail("REFERENCE_REQUIRED", "La référence du versement est obligatoire.");
  return { ok: true, to, releasesReservation: to === "rejected" || to === "cancelled" || to === "paid" };
}

// Qui peut examiner un retrait : le fondateur principal, ou un rôle ayant la permission « withdrawals ».
export function canReview(actorUid, permissions) {
  if (actorUid === FOUNDER_UID) return true;
  return Array.isArray(permissions) && permissions.includes("withdrawals");
}
