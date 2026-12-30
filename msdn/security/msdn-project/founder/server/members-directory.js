// Annuaire des membres pour les formulaires du fondateur : nom affiché, jamais l'identifiant comme libellé.
// RÉSERVÉ au fondateur principal.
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
    const snap = await getDatabase(app).ref(`${DB_ROOT}/users`).limitToLast(1000).get();
    const members = Object.entries(snap.val() || {})
      .filter(([uid, p]) => /^[A-Za-z0-9_-]{5,128}$/.test(uid) && p && typeof p === "object")
      .map(([uid, p]) => ({ uid, name: String(p.name || p.displayName || p.fullName || "Membre sans nom").slice(0, 80), banned: p.banned === true }))
      .sort((a, b) => a.name.localeCompare(b.name, "fr"));
    return json({ ok: true, members });
  } catch (e) {
    return json({ ok: false, message: "Annuaire indisponible pour le moment." }, 500);
  }
}
