// Chiffres publics pour la page d'accueil : membres actifs + classement (sans téléphone ni données privées).
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getDatabase } from "./_cloudflare-database.js";
import { publicLeaderboardRows } from "./_public-stats.js";
const env = (p, n) => process.env[p + n];
let memo = null, memoAt = 0;
const out = (d, cache) => new Response(JSON.stringify(d), { status: 200, headers: { "content-type": "application/json; charset=utf-8", "cache-control": cache } });
export default async function handler() {
  if (memo && Date.now() - memoAt < 5000) return out(memo, "no-store");
  const empty = { registeredMembers: null, activeMembers: null, leaderboard: [] };
  try {
    const raw = env("FIREBASE_", "SERVICE_ACCOUNT_JSON"), url = env("FIREBASE_", "DATABASE_URL");
    if (!raw || !url) return out(empty, "no-store");
    const app = getApps()[0] || initializeApp({ credential: cert(JSON.parse(raw)), databaseURL: url.trim() });
    const db = getDatabase(app);
    const [users, lb, optOut] = await Promise.all([
      db.ref("msdn/v3/users").get(),
      db.ref("msdn/v3/leaderboard").orderByChild("income").limitToLast(100).get(),
      db.ref("msdn/v3/leaderboardOptOut").get()
    ]);
    let active = 0, registered = 0;
    users.forEach(c => { const v = c.val(); if (v && typeof v === "object") { registered++; if (v.banned !== true && v.planStatus === "active") active++; } });
    const rows = publicLeaderboardRows(lb.val() || {}, optOut.val() || {}, 10);
    memo = { registeredMembers: registered, activeMembers: active, leaderboard: rows }; memoAt = Date.now();
    return out(memo, "no-store");
  } catch (e) {
    return out(empty, "no-store");
  }
}
