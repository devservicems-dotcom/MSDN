import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { totpEnabled, sessionOpen, openSession, FOUNDER_UID } from "./_totp.js";

const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON, databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error("Server Firebase non configuré");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL });
}
// POST { action: "status" | "verify", code? } — réservé au Fondateur principal.
export default async function handler(req) {
  if (req.method !== "POST") return json({ message: "Méthode non autorisée." }, 405);
  try {
    const app = adminApp();
    const h = req.headers.get("authorization") || "";
    const bearer = h.startsWith("Bearer ") ? h.slice(7) : "";
    if (!bearer) return json({ ok: false, message: "Authentification requise." }, 401);
    const user = await getAuth(app).verifyIdToken(bearer, true);
    if (user.uid !== FOUNDER_UID) return json({ ok: false, code: "FORBIDDEN", message: "Réservé au Fondateur principal." }, 403);
    const db = getDatabase(app), body = await req.json().catch(() => ({}));
    if (body.action === "status") return json({ ok: true, enabled: totpEnabled(), verified: totpEnabled() ? await sessionOpen(db, user.uid) : true });
    if (body.action === "verify") { const r = await openSession(db, user.uid, body.code); return json(r, r.ok ? 200 : r.status); }
    return json({ ok: false, code: "ACTION_INVALID", message: "Action inconnue." }, 400);
  } catch (e) {
    console.error("totp:", String(e?.message || e).slice(0, 200));
    return json({ ok: false, code: "ERREUR_SERVEUR", message: "Opération impossible pour le moment." }, 500);
  }
}
