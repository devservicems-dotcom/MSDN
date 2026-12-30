import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { hitRateLimit } from "./_ratelimit.js";
import { validateReportInput } from "./_diffuseur-rules.js";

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

// Signalement ou contestation liée à une campagne ou à une preuve. Le membre ne peut signaler que ses propres preuves.
export default async function handler(req) {
  if (req.method !== "POST") return json({ ok: false, message: "Méthode non autorisée." }, 405);
  try {
    const bearer = (req.headers.get("authorization") || "").startsWith("Bearer ") ? req.headers.get("authorization").slice(7) : "";
    if (!bearer) return json({ ok: false, message: "Authentification requise." }, 401);
    const app = adminApp();
    const user = await getAuth(app).verifyIdToken(bearer, true);
    if (user.email_verified !== true) return json({ ok: false, message: "Adresse e-mail non vérifiée." }, 403);
    const db = getDatabase(app);
    const limit = await hitRateLimit(db, "diffuseurReport", user.uid, { limit: 5, windowMs: 600000 });
    if (!limit.allowed) return json({ ok: false, code: "RATE_LIMIT", message: "Trop de signalements. Réessaie dans 10 minutes." }, 429);

    const parsed = validateReportInput(await req.json().catch(() => null));
    if (!parsed.ok) return json({ ok: false, message: parsed.message }, 400);
    const { kind, campaignId, submissionId, message } = parsed.value;

    if (submissionId) {
      const sub = await db.ref(`${DB_ROOT}/diffuseurSubmissions/${user.uid}/${submissionId}`).get();
      if (!sub.exists()) return json({ ok: false, message: "Preuve introuvable sur ton compte." }, 404);
    }
    if (campaignId) {
      const camp = await db.ref(`${DB_ROOT}/publicConfig/campaigns/${campaignId}`).get();
      if (!camp.exists()) return json({ ok: false, message: "Campagne introuvable." }, 404);
    }

    const now = Date.now();
    const id = `rep_${now}_${Math.random().toString(36).slice(2, 10)}`;
    const report = {
      id, uid: user.uid, kind, campaignId, submissionId, message, status: "open", createdAt: now,
      history: [{ at: now, by: "member", text: message }],
    };
    await db.ref(`${DB_ROOT}/diffuseurReports/${user.uid}/${id}`).set(report);
    const { notifyFounder } = await import("./_notify.js");
    await notifyFounder(db, { title: "Signalement Diffuseur", message: `Un membre a ouvert un signalement : ${kind}.`, url: "/" }).catch(() => {});
    return json({ ok: true, id, status: "open", message: "Signalement transmis. Le Fondateur te répondra dans l’espace Diffuseur." }, 201);
  } catch (error) {
    console.error("diffuseur report failed", String(error?.code || error?.message || "server_error").slice(0, 100));
    return json({ ok: false, message: "Impossible d’envoyer le signalement pour le moment. Réessaie plus tard." }, 500);
  }
}
