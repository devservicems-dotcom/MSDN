// Expiration planifiée après 30 minutes de toute commande non finale.
// Une commande non confirmée à l'expiration est fermée sans crédit ni activation.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getDatabase } from "./_cloudflare-database.js";

const DB_ROOT = "msdn/v3";
export const PAYMENT_EXPIRY_MS = 30 * 60 * 1000;
const FINAL_STATUSES = new Set(["paid", "success", "failed", "rejected", "refused", "expired", "cancelled", "canceled"]);

function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON, databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error("Server Firebase non configuré");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL: databaseURL.trim() });
}
function isFinal(status) { return FINAL_STATUSES.has(String(status || "").toLowerCase()); }
async function expireMemberOrder(db, uid, ref, order, now) {
  const orderRef = db.ref(`${DB_ROOT}/paymentOrders/${uid}/${ref}`);
  const current = (await orderRef.get()).val() || {};
  if (isFinal(current.status)) return false;
  // Une commande déjà transmise au fournisseur (jeton MoneyFusion ou référence MSDN KomiPay) garde
  // la possibilité d'être revérifiée : un paiement réellement débité n'est jamais figé en « expiré ».
  const reachedProvider = Boolean(String(current.moneyfusionToken || current.referenceTransaction || current.providerInitiatedAt || "").trim());
  const patch = { status: "expired", providerTerminal: !reachedProvider, autoExpired: true, expiredAt: now, updatedAt: now, providerMessage: reachedProvider ? "Paiement non confirmé après 30 minutes. Si tu as été débité, ne repaie pas : utilise « Vérifier le paiement » pour interroger le fournisseur." : "Paiement non confirmé : expiration automatique après 30 minutes. Tu peux créer une nouvelle commande." };
  await orderRef.update(patch);
  await db.ref(`${DB_ROOT}/paymentRequests/${uid}/${ref}`).update({ status: "expired", ...patch }).catch(() => {});
  const links = [];
  if (current.purpose === "deposit") links.push(`${DB_ROOT}/depositRequests/${uid}/${ref}`);
  if (current.purpose === "campaign") links.push(`${DB_ROOT}/campaignRequests/${uid}/${ref}`);
  for (const path of links) await db.ref(path).update({ status: "expired", autoExpired: true, expiredAt: now, updatedAt: now, providerMessage: patch.providerMessage }).catch(() => {});
  return true;
}
async function expireGuestOrder(db, ref, order, now) {
  const orderRef = db.ref(`${DB_ROOT}/guestOrders/${ref}`);
  const current = (await orderRef.get()).val() || {};
  if (isFinal(current.status)) return false;
  await orderRef.update({ status: "expired", providerTerminal: true, autoExpired: true, expiredAt: now, updatedAt: now, providerMessage: "Paiement non confirmé : expiration automatique après 30 minutes. Tu peux créer une nouvelle commande." });
  return true;
}
async function expireChariowOrder(db, ref, order, now) {
  const orderRef = db.ref(`${DB_ROOT}/chariowGuestOrders/${ref}`);
  const current = (await orderRef.get()).val() || {};
  if (isFinal(current.status)) return false;
  await orderRef.update({ status: "expired", providerTerminal: true, autoExpired: true, expiredAt: now, updatedAt: now, providerMessage: "Paiement Chariow non confirmé : expiration automatique après 30 minutes. Tu peux créer une nouvelle commande." });
  return true;
}
export async function refuseStalePayments(now = Date.now()) {
  const db = getDatabase(adminApp());
  let expired = 0, protectedPending = 0;
  const all = (await db.ref(`${DB_ROOT}/paymentOrders`).get()).val() || {};
  for (const [uid, byRef] of Object.entries(all)) {
    for (const [ref, order] of Object.entries(byRef || {})) {
      if (!order || typeof order !== "object" || isFinal(order.status)) continue;
      if (now - (Number(order.createdAt) || now) < PAYMENT_EXPIRY_MS) continue;
      if (await expireMemberOrder(db, uid, ref, order, now)) expired++;
    }
  }
  const guests = (await db.ref(`${DB_ROOT}/guestOrders`).get()).val() || {};
  for (const [ref, order] of Object.entries(guests)) {
    if (!order || typeof order !== "object" || isFinal(order.status)) continue;
    if (now - (Number(order.createdAt) || now) < PAYMENT_EXPIRY_MS) continue;
    if (await expireGuestOrder(db, ref, order, now)) expired++;
  }
  const chariow = (await db.ref(`${DB_ROOT}/chariowGuestOrders`).get()).val() || {};
  for (const [ref, order] of Object.entries(chariow)) {
    if (!order || typeof order !== "object" || isFinal(order.status)) continue;
    if (now - (Number(order.createdAt) || now) < PAYMENT_EXPIRY_MS) continue;
    if (await expireChariowOrder(db, ref, order, now)) expired++;
  }
  return { expired, refused: expired, protectedPending };
}
