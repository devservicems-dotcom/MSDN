import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { hitRateLimit } from "./_ratelimit.js";
import { dailyStatusCode, todayKey } from "./_diffuseur-rules.js";

const DB_ROOT = "msdn/v3";
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" },
});
function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error("Firebase serveur non configuré");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL });
}

// Donne au membre son code du jour pour une campagne ouverte. Le code ne sert qu'à relier la preuve à son statut WhatsApp.
export default async function handler(req) {
  if (req.method !== "POST") return json({ ok: false, message: "Méthode non autorisée." }, 405);
  try {
    const bearer = (req.headers.get("authorization") || "").startsWith("Bearer ") ? req.headers.get("authorization").slice(7) : "";
    if (!bearer) return json({ ok: false, message: "Authentification requise." }, 401);
    const app = adminApp();
    const user = await getAuth(app).verifyIdToken(bearer, true);
    if (user.email_verified !== true) return json({ ok: false, message: "Adresse e-mail non vérifiée." }, 403);
    const db = getDatabase(app);
    const limit = await hitRateLimit(db, "diffuseurStatusCode", user.uid, { limit: 30, windowMs: 60000 });
    if (!limit.allowed) return json({ ok: false, code: "RATE_LIMIT", message: "Trop de demandes. Réessaie dans une minute." }, 429);

    const body = await req.json().catch(() => null);
    const campaignId = String(body?.campaignId || "").trim();
    if (!/^[A-Za-z0-9_-]{1,180}$/.test(campaignId)) return json({ ok: false, message: "Campagne invalide." }, 400);
    const now = Date.now();
    const [profileSnap, campSnap] = await Promise.all([
      db.ref(`${DB_ROOT}/users/${user.uid}`).get(),
      db.ref(`${DB_ROOT}/publicConfig/campaigns/${campaignId}`).get(),
    ]);
    if (!profileSnap.exists()) return json({ ok: false, message: "Profil membre introuvable." }, 404);
    const profile = profileSnap.val() || {};
    if (profile.banned === true) return json({ ok: false, message: "Compte bloqué. Contacte le support." }, 403);
    if (String(profile.planStatus || "").toLowerCase() !== "active") return json({ ok: false, message: "Un Pass actif est requis." }, 403);
    const campaign = campSnap.exists() ? campSnap.val() : null;
    const status = String(campaign?.status || "").toLowerCase();
    const open = campaign && campaign.active !== false && (status === "published" || status === "active")
      && (!Number(campaign.startsAt) || Number(campaign.startsAt) <= now) && (!Number(campaign.endsAt) || Number(campaign.endsAt) >= now);
    if (!open) return json({ ok: false, message: "Cette campagne n’est pas ouverte." }, 404);

    const day = todayKey(now);
    return json({
      ok: true,
      code: dailyStatusCode(user.uid, campaignId, day),
      day,
      message: "Publie ce code dans ton statut WhatsApp avec la vidéo de la campagne, puis recopie-le dans ta preuve.",
    });
  } catch (error) {
    console.error("diffuseur status code failed", String(error?.code || error?.message || "server_error").slice(0, 100));
    return json({ ok: false, message: "Impossible de générer ton code pour le moment. Réessaie plus tard." }, 500);
  }
}
