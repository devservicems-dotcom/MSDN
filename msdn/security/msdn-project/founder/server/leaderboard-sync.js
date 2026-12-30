// Recalcule le revenu affiché dans le classement CÔTE SERVEUR.
// Le membre ne fournit jamais de montant : on lit son profil et ses retraits validés dans la base,
// puis on écrit le résultat avec le compte de service (qui contourne les règles client).
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
const DB_ROOT = "msdn/v3";
const MIN_INTERVAL_MS = 30000;
const env = (p, n) => process.env[p + n];
function json(d, s = 200) {
  return new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
}
function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = env("FIREBASE_", "SERVICE_ACCOUNT_JSON"), databaseURL = env("FIREBASE_", "DATABASE_URL");
  if (!raw || !databaseURL) throw new Error("Server Firebase non configuré");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL: databaseURL.trim() });
}
const num = v => Math.max(0, Math.floor(Number(v) || 0));
export default async function handler(req) {
  if (req.method !== "POST") return json({ message: "Méthode non autorisée." }, 405);
  try {
    const app = adminApp();
    const h = req.headers.get("authorization") || "", bearer = h.startsWith("Bearer ") ? h.slice(7) : "";
    if (!bearer) return json({ message: "Authentification requise." }, 401);
    const user = await getAuth(app).verifyIdToken(bearer, true);
    if (user.email_verified !== true) return json({ message: "Adresse e-mail non vérifiée." }, 403);
    const db = getDatabase(app);
    const [userSnap, lbSnap, wdSnap] = await Promise.all([
      db.ref(`${DB_ROOT}/users/${user.uid}`).get(),
      db.ref(`${DB_ROOT}/leaderboard/${user.uid}`).get(),
      db.ref(`${DB_ROOT}/withdrawalRequests/${user.uid}`).get()
    ]);
    if (!userSnap.exists()) return json({ message: "Profil membre introuvable." }, 404);
    const p = userSnap.val() || {};
    if (p.banned === true) return json({ message: "Compte bloqué." }, 403);
    if (!lbSnap.exists()) {
      // Inscription automatique : seulement si le fondateur l'a activée ET le membre a un Pass actif ET ne l'a pas quittée.
      const cfg = (await db.ref(`${DB_ROOT}/publicConfig/leaderboardSettings`).get()).val() || {};
      const left = (await db.ref(`${DB_ROOT}/leaderboardOptOut/${user.uid}`).get()).exists();
      if (cfg.autoJoin !== true || left || String(p.planStatus || "").toLowerCase() !== "active") return json({ ok: true, optedIn: false });
      await db.ref(`${DB_ROOT}/leaderboard/${user.uid}`).set({ uid: user.uid, name: String(p.name || "Membre").slice(0, 40), avatar: String(p.avatarUrl || "").slice(0, 300), income: 0, updatedAt: Date.now(), autoJoined: true });
    }
    const lb = lbSnap.val() || {};
    // Une valeur explicitement personnalisée par le Fondateur est prioritaire.
    // Le marqueur incomeManual doit être activé en même temps que la modification
    // du montant dans msdn/v3/leaderboard/{uid}; la synchronisation ne l'écrase jamais.
    if (lb.incomeManual === true || lb.incomeMode === "manual") {
      return json({ ok: true, optedIn: true, income: num(lb.income), manual: true });
    }
    // Valeur modifiée hors synchronisation (console Firebase ou Fondateur) : elle est conservée et marquée manuelle,
    // pour qu'une nouvelle synchronisation ne l'écrase pas.
    if (lb.incomeComputed !== undefined && lb.income !== undefined && num(lb.income) !== num(lb.incomeComputed)) {
      await db.ref(`${DB_ROOT}/leaderboard/${user.uid}`).update({ incomeManual: true, incomeMode: "manual", incomeManualAt: Date.now() });
      return json({ ok: true, optedIn: true, income: num(lb.income), manual: true });
    }
    if (lb.incomeSyncedAt && Date.now() - Number(lb.incomeSyncedAt) < MIN_INTERVAL_MS) {
      return json({ ok: true, optedIn: true, income: num(lb.income), throttled: true });
    }
    // Retraits comptés seulement s'ils sont approuvés ou payés (lus côté serveur).
    let paid = 0;
    wdSnap.forEach(c => {
      const w = c.val() || {};
      const st = String(w.status || "").toLowerCase(); if (st === "paid" || (st === "approved" && w.debited === true)) paid += num(w.amount);
    });
    const income = num(p.balance) + num(p.taskBalance) + num(p.commissionBalance) + paid;
    if (income !== num(lb.income) || num(lb.incomeComputed) !== income) {
      await db.ref(`${DB_ROOT}/leaderboard/${user.uid}`).update({ income, incomeComputed: income, incomeSyncedAt: Date.now(), updatedAt: Date.now() });
    }
    return json({ ok: true, optedIn: true, income });
  } catch (e) {
    const m = String(e?.message || "");
    if (/non configuré|invalide/.test(m)) return json({ message: "Service de classement non configuré." }, 500);
    return json({ message: "Synchronisation impossible pour le moment." }, 500);
  }
}
