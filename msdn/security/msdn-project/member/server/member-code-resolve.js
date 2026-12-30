// Résout un code de parrainage à 6 chiffres vers le parrain (uid + nom public). Lecture seule, limitée par IP.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getDatabase } from "./_cloudflare-database.js";
import { hitRateLimit } from "./_ratelimit.js";
const DB_ROOT = "msdn/v3";
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON, databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error("Server Firebase non configuré");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL: databaseURL.trim() });
}
export default async function handler(req) {
  if (req.method !== "POST") return json({ message: "Méthode non autorisée." }, 405);
  try {
    const app = adminApp();
    const db = getDatabase(app);
    const ip = String(req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "anonyme").slice(0, 80);
    const rl = await hitRateLimit(db, "memberCodeResolve", ip, { limit: 30, windowMs: 60000 });
    if (!rl.allowed) return json({ ok: false, code: "RATE_LIMIT", message: "Trop de tentatives. Réessaie dans une minute." }, 429);
    const body = await req.json().catch(() => ({}));
    const code = String(body.code || "").trim();
    if (!/^\d{6}$/.test(code)) return json({ ok: false, code: "CODE_INVALID", message: "Le code doit comporter 6 chiffres." }, 400);
    const entry = (await db.ref(`${DB_ROOT}/memberCodes/${code}`).get()).val();
    if (!entry || !entry.uid) return json({ ok: false, code: "CODE_NOT_FOUND", message: "Aucun membre ne correspond à ce code." }, 404);
    return json({ ok: true, uid: String(entry.uid), name: String(entry.name || "").slice(0, 60) });
  } catch (e) {
    return json({ ok: false, message: "Vérification du code impossible pour le moment." }, 500);
  }
}
