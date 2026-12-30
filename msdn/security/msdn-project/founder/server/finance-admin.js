import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { FOUNDER_UID } from "./_team.js";
import { enforceTotp } from "./_totp.js";
import { normalizeSettings, normalizeRates } from "./_activation.js";
import { effectivePrice } from "./_pricing.js";

// Actions d'argent réservées au fondateur principal OU à une personne ayant la permission « finance ».
// Chaque écriture est validée côté serveur et journalisée.

const DB_ROOT = "msdn/v3";
function json(d, s = 200) {
  return new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}
function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON, databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error("Server Firebase non configuré");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL });
}
async function audit(db, entry) {
  const k = db.ref(`${DB_ROOT}/adminLogs`).push().key;
  await db.ref(`${DB_ROOT}/adminLogs/${Date.now()}_${k}`).set({ ...entry, createdAt: Date.now() });
}

export function validatePromo(plan, promo, now) {
  const normal = Math.floor(Number(plan?.price));
  if (!Number.isSafeInteger(normal) || normal <= 0) return { ok: false, code: "PRICE", message: "Offre sans prix valide." };
  if (promo.enabled !== true) return { ok: true, value: { enabled: false, updatedAt: now } };
  const pp = Number(promo.promoPrice), pc = Number(promo.percent);
  const okPrice = Number.isSafeInteger(pp) && pp > 0 && pp < normal;
  const okPct = Number.isSafeInteger(pc) && pc >= 1 && pc <= 90;
  if (!okPrice && !okPct) return { ok: false, code: "PROMO", message: "Prix réduit inférieur au prix normal, ou pourcentage entre 1 et 90." };
  const start = Number(promo.startsAt), end = Number(promo.endsAt);
  if (Number.isFinite(start) && Number.isFinite(end) && end <= start) return { ok: false, code: "DATES", message: "La fin doit être après le début." };
  const value = { enabled: true, updatedAt: now };
  if (okPrice) value.promoPrice = pp; else value.percent = pc;
  if (Number.isFinite(start)) value.startsAt = start;
  if (Number.isFinite(end)) value.endsAt = end;
  const check = effectivePrice({ price: normal, promo: value }, now);
  if (!check.promo) return { ok: false, code: "PROMO", message: "Cette promotion ne serait pas appliquée : vérifie les dates." };
  return { ok: true, value };
}

export default async function handler(req) {
  if (req.method !== "POST") return json({ message: "Méthode non autorisée." }, 405);
  try {
    const app = adminApp();
    const h = req.headers.get("authorization") || "";
    const bearer = h.startsWith("Bearer ") ? h.slice(7) : "";
    if (!bearer) return json({ ok: false, message: "Authentification requise." }, 401);
    const user = await getAuth(app).verifyIdToken(bearer, true);
    const db = getDatabase(app);
    const perms = (await db.ref(`${DB_ROOT}/adminRoles/${user.uid}/permissions/finance`).get()).val();
    if (user.uid !== FOUNDER_UID && perms !== true) return json({ ok: false, code: "FORBIDDEN", message: "Action réservée à la finance." }, 403);
    const totp = await enforceTotp(db, user.uid); if (totp) return totp;
    const body = await req.json().catch(() => ({}));
    const now = Date.now();

    // Paiement par carte (Guichet KomiPay) : le fondateur saisit la référence lue dans son espace KomiPay.
    // Il ne confirme RIEN lui-même : payment-status interroge ensuite KomiPay et n'active que sur « Success ».
    if (body.action === "attachGatewayRef") {
      const uid = String(body.uid || ""), id = String(body.referenceExterne || ""), tref = String(body.referenceTransaction || "").trim();
      if (!/^[A-Za-z0-9_-]{8,128}$/.test(uid) || !/^MSDN-[A-Za-z0-9_-]{10,180}$/.test(id)) return json({ ok: false, code: "ORDER", message: "Commande invalide." }, 422);
      if (!/^[A-Za-z0-9_.-]{6,80}$/.test(tref)) return json({ ok: false, code: "REF", message: "Référence KomiPay invalide." }, 422);
      const oRef = db.ref(`${DB_ROOT}/paymentOrders/${uid}/${id}`), order = (await oRef.get()).val();
      if (!order || order.gateway !== true) return json({ ok: false, code: "NOT_GATEWAY", message: "Cette commande n’est pas un paiement par carte." }, 404);
      if (order.status !== "pending") return json({ ok: false, code: "STATUS", message: "Cette commande n’est plus en attente." }, 409);
      if (order.referenceTransaction) return json({ ok: false, code: "ALREADY", message: "Une référence est déjà enregistrée." }, 409);
      // Une référence KomiPay ne peut servir qu'une seule fois (évite de faire payer deux commandes avec un seul paiement).
      const lock = await db.ref(`${DB_ROOT}/komipayRefs/${tref}`).transaction((cur) => (cur === null ? { uid, id, at: now } : undefined));
      if (!lock.committed) return json({ ok: false, code: "REF_USED", message: "Cette référence est déjà utilisée." }, 409);
      await db.ref().update({
        [`${DB_ROOT}/paymentOrders/${uid}/${id}/referenceTransaction`]: tref,
        [`${DB_ROOT}/paymentOrders/${uid}/${id}/transactionRef`]: tref,
        [`${DB_ROOT}/paymentRequests/${uid}/${id}/referenceTransaction`]: tref,
        [`${DB_ROOT}/paymentRequests/${uid}/${id}/transactionRef`]: tref,
      });
      await audit(db, { actorUid: user.uid, action: "finance.attachGatewayRef", targetUid: uid, referenceExterne: id, referenceTransaction: tref });
      return json({ ok: true, message: "Référence enregistrée. Le membre peut maintenant appuyer sur « Vérifier le paiement » : KomiPay confirmera avant toute activation." });
    }

    if (body.action === "commissionSettings") {
      const raw = body.settings && typeof body.settings === "object" ? body.settings : {};
      const amount = Number(raw.companyFeeAmount);
      if (raw.companyFeeAmount !== undefined && (!Number.isSafeInteger(amount) || amount < 0 || amount > 100000)) return json({ ok: false, code: "AMOUNT", message: "Montant entreprise : entre 0 et 100 000 FCFA." }, 422);
      const rates = raw.referralRates || {};
      for (const k of Object.keys(rates)) {
        const v = Number(rates[k]);
        if (!Number.isFinite(v) || v < 0 || v > 0.5) return json({ ok: false, code: "RATE", message: "Barème " + k + " : entre 0 et 50 %." }, 422);
      }
      const next = { ...normalizeSettings(raw), referralRates: normalizeRates(rates), updatedAt: now, updatedBy: user.uid };
      await db.ref(`${DB_ROOT}/publicConfig/commissionSettings`).set(next);
      await audit(db, { actorUid: user.uid, action: "finance.commissionSettings", settings: next });
      return json({ ok: true, message: "Paramètres de commissions enregistrés." });
    }

    if (body.action === "promo") {
      const id = String(body.planId || "").toLowerCase();
      if (!/^[a-z0-9_-]{2,30}$/.test(id)) return json({ ok: false, code: "PLAN", message: "Offre invalide." }, 422);
      const plan = (await db.ref(`${DB_ROOT}/publicConfig/passPlans/${id}`).get()).val();
      if (!plan) return json({ ok: false, code: "NOT_FOUND", message: "Offre introuvable." }, 404);
      const v = validatePromo(plan, body.promo || {}, now);
      if (!v.ok) return json({ ok: false, code: v.code, message: v.message }, 422);
      await db.ref(`${DB_ROOT}/publicConfig/passPlans/${id}/promo`).set({ ...v.value, updatedBy: user.uid });
      await audit(db, { actorUid: user.uid, action: "finance.promo", planId: id, promo: v.value });
      return json({ ok: true, message: "Promotion enregistrée." });
    }

    return json({ ok: false, code: "ACTION_INVALID", message: "Action inconnue." }, 400);
  } catch (e) {
    console.error("finance-admin:", String(e?.message || e).slice(0, 200));
    return json({ ok: false, code: "ERREUR_SERVEUR", message: "Opération impossible pour le moment." }, 500);
  }
}
