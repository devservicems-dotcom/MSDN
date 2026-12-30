// Chiffres réels de l'écosystème : membres et commandes de paiement. RÉSERVÉ au fondateur principal.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { FOUNDER_UID } from "./_team.js";
const DB_ROOT = "msdn/v3";
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON, databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error("Server Firebase non configuré");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL: databaseURL.trim() });
}
export default async function handler(req) {
  if (req.method !== "GET") return json({ message: "Méthode non autorisée." }, 405);
  try {
    const app = adminApp();
    const h = req.headers.get("authorization") || "", bearer = h.startsWith("Bearer ") ? h.slice(7) : "";
    if (!bearer) return json({ ok: false, message: "Authentification requise." }, 401);
    const user = await getAuth(app).verifyIdToken(bearer, true);
    if (user.uid !== FOUNDER_UID) return json({ ok: false, code: "FORBIDDEN", message: "Action réservée au fondateur principal." }, 403);
    const db = getDatabase(app);
    const users = (await db.ref(`${DB_ROOT}/users`).get()).val() || {};
    const orders = (await db.ref(`${DB_ROOT}/paymentOrders`).get()).val() || {};
    let total = 0, paid = 0, pending = 0, failed = 0, paidAmount = 0;
    for (const byRef of Object.values(orders)) {
      for (const o of Object.values(byRef || {})) {
        if (!o || typeof o !== "object") continue;
        total++;
        const st = String(o.status || "").toLowerCase();
        if (st === "paid") { paid++; paidAmount += Number(o.amount) || 0; }
        else if (st === "pending" || st === "initiating") pending++;
        else if (st === "failed" || st === "rejected") failed++;
      }
    }
    const ledger = (await db.ref(`${DB_ROOT}/commissionLedger`).get()).val() || {};
    let commissionTotal = 0, commissionCount = 0;
    for (const byRef of Object.values(ledger)) {
      for (const entry of Object.values(byRef || {})) {
        if (!entry || typeof entry !== "object" || entry.balanceApplied !== true) continue;
        commissionTotal += Number(entry.commission) || 0;
        commissionCount++;
      }
    }
    return json({ ok: true, members: Object.keys(users).length, payments: { total, paid, pending, failed, paidAmount }, commissions: { total: commissionTotal, count: commissionCount } });
  } catch (e) {
    return json({ ok: false, message: "Chiffres indisponibles pour le moment." }, 500);
  }
}
