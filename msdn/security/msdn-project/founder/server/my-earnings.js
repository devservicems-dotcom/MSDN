// Espace cofondateur : gains et demandes de retrait de la personne connectée uniquement.
// Lecture seule ; les retraits passent par withdrawal-action (même circuit que les membres).
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { walletTotals } from "./_wallet-balance.js";
import { WD_MIN, WD_FEE_PCT, FOUNDER_UID } from "./_withdrawal.js";
import { loadWorkSettings, revenueOf, growthPool, monthKeyOf, dayKeyOf, previousMonthKey, WORK_KINDS } from "./_work-credit.js";

const DB_ROOT = "msdn/v3";
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON, databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error("Server Firebase non configuré");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL: databaseURL.trim() });
}

export default async function handler(req) {
  if (req.method !== "GET") return json({ ok: false, message: "Méthode non autorisée." }, 405);
  try {
    const app = adminApp();
    const h = req.headers.get("authorization") || "";
    const bearer = h.startsWith("Bearer ") ? h.slice(7) : "";
    if (!bearer) return json({ ok: false, code: "AUTH", message: "Authentification requise." }, 401);
    const user = await getAuth(app).verifyIdToken(bearer, true);
    const db = getDatabase(app);
    let allowed = user.uid === FOUNDER_UID;
    if (!allowed) {
      const access = (await db.ref(`founderCenter/access/${user.uid}`).get()).val();
      allowed = !!access && access.status === "active";
    }
    if (!allowed) return json({ ok: false, code: "FORBIDDEN", message: "Espace réservé aux membres actifs du Founder Center." }, 403);

    const profile = (await db.ref(`${DB_ROOT}/users/${user.uid}`).get()).val();
    const hasProfile = !!profile && typeof profile === "object";
    const t = hasProfile ? walletTotals(profile) : { balance: 0, taskBalance: 0, reserved: 0, locked: 0, free: 0 };
    const raw = (await db.ref(`${DB_ROOT}/withdrawalRequests/${user.uid}`).limitToLast(50).get()).val() || {};
    const requests = Object.entries(raw).map(([id, r]) => ({
      id, amount: Number(r?.amount) || 0, fee: Number(r?.fee) || 0, net: Number(r?.net) || 0,
      status: String(r?.status || ""), method: String(r?.method || "").slice(0, 40), createdAt: Number(r?.createdAt) || 0,
    })).sort((a, b) => b.createdAt - a.createdAt);
    const totalPaid = requests.filter(x => x.status === "paid").reduce((s, x) => s + x.net, 0);
    // Gains de travail et part de la croissance (estimation pour le mois en cours).
    const now = Date.now(), mk = monthKeyOf(now), dk = dayKeyOf(now);
    const s = await loadWorkSettings(db);
    const mine = (await db.ref(`${DB_ROOT}/workCredits/${user.uid}`).get()).val() || {};
    const todayAmount = Number(mine?.days?.[dk]?.amount) || 0;
    const monthActions = Number(mine?.months?.[mk]?.actions) || 0;
    const monthAmount = Number(mine?.months?.[mk]?.amount) || 0;
    const payouts = Object.entries(mine.payouts || {}).map(([month, v]) => ({ month, amount: Number(v?.amount) || 0, actions: Number(v?.actions) || 0 })).sort((a, b) => (a.month < b.month ? 1 : -1));
    const all = (await db.ref(`${DB_ROOT}/workCredits`).get()).val() || {};
    let totalWork = 0;
    let totalActions = 0;
    for (const [uid, v] of Object.entries(all)) if (!v?.flags?.[mk]) { totalWork += Number(v?.months?.[mk]?.amount) || 0; totalActions += Number(v?.months?.[mk]?.actions) || 0; }
    const feePool = Number((await db.ref(`${DB_ROOT}/withdrawalPool/${mk}/fees`).get()).val()) || 0;
    const myShare = totalWork > 0 && !mine?.flags?.[mk] ? Math.floor(feePool * monthAmount / totalWork) : 0;
    return json({
      ok: true, hasProfile, emailVerified: user.email_verified === true,
      totals: { balance: t.balance, taskBalance: t.taskBalance, reserved: t.reserved, locked: t.locked, free: t.free, referrals: Number(profile?.referralsCount) || 0, totalPaid },
      feeRate: WD_FEE_PCT, minAmount: WD_MIN, requests: requests.slice(0, 30),
      paymentMethods: Object.values((await db.ref(`${DB_ROOT}/publicConfig/paymentMethods`).get()).val() || {}),
      withdrawMethods: Object.entries((await db.ref(`${DB_ROOT}/publicConfig/withdrawMethods`).get()).val() || {}).map(([k, v]) => ({ ...(v || {}), id: v?.id || k })),
      affiliate: { pointsPerPurchase: Number((await db.ref(`${DB_ROOT}/publicConfig/commissionSettings/affiliateBonus`).get()).val()?.pointsPerPurchase) || 0, cap: Number((await db.ref(`${DB_ROOT}/publicConfig/commissionSettings/affiliateBonus`).get()).val()?.cap) || 0 },
      work: {
        enabled: s.enabled, perAction: s.perAction, dailyCap: s.dailyCap, growthRate: s.growthRate, cofounderShare: s.cofounderShare,
        today: { amount: todayAmount, cap: s.dailyCap },
        month: { key: mk, actions: monthActions, amount: monthAmount, totalActions },
        projection: { feePool, totalWork, myShare, monthWork: monthAmount },
        payouts: payouts.slice(0, 24),
        flagged: !!mine?.flags?.[mk],
        flagReason: mine?.flags?.[mk]?.reason || '',
        rejectedThisMonth: Number(mine?.months?.[mk]?.rejected) || 0,
        catalog: Object.entries(WORK_KINDS).map(([kind, def]) => ({ kind, label: def.label, rate: s.rates[kind], cap: def.cap })),
      },
    });
  } catch (e) {
    console.error("my-earnings:", String(e?.message || "").slice(0, 200));
    return json({ ok: false, code: "ERREUR_SERVEUR", message: "Chiffres indisponibles pour le moment." + (String(e?.message || "").trim() ? " Détail : " + String(e.message).slice(0, 160) : "") }, 500);
  }
}
