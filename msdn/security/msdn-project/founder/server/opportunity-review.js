import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";

const ADMIN_UID = "8hq8VLvE3VXVPNANM6kyuWmw4k43";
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

export default async function handler(req) {
  if (req.method !== "POST") return json({ ok: false, message: "Méthode non autorisée." }, 405);
  try {
    const authHeader = req.headers.get("authorization") || "";
    const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
    if (!bearer) return json({ ok: false, message: "Authentification requise." }, 401);
    const app = adminApp();
    const identity = await getAuth(app).verifyIdToken(bearer, true);
    if (identity.uid !== ADMIN_UID) return json({ ok: false, message: "Accès réservé au Fondateur principal." }, 403);
    const body = await req.json().catch(() => null);
    const opportunityId = String(body?.opportunityId || "").trim();
    const candidateUid = String(body?.candidateUid || "").trim();
    const status = String(body?.status || "").trim();
    const note = String(body?.note || "").trim().slice(0, 1200);
    if (!/^[A-Za-z0-9_-]{1,120}$/.test(opportunityId) || !/^[A-Za-z0-9_-]{1,128}$/.test(candidateUid)) return json({ ok: false, message: "Identifiants invalides." }, 400);
    if (!new Set(["in_review", "shortlisted", "accepted", "rejected"]).has(status)) return json({ ok: false, message: "Statut de revue invalide." }, 400);
    const db = getDatabase(app);
    const inboxRef = db.ref(`jobAdminInbox/${opportunityId}/${candidateUid}`);
    const appRef = db.ref(`jobApplications/${opportunityId}/${candidateUid}`);
    const [inboxSnap, applicationSnap] = await Promise.all([inboxRef.get(), appRef.get()]);
    if (!inboxSnap.exists() || !applicationSnap.exists()) return json({ ok: false, message: "Candidature introuvable." }, 404);
    const item = inboxSnap.val() || {};
    if (item.consent !== true) return json({ ok: false, message: "Consentement du candidat absent; accès refusé." }, 403);
    const current = String(item.status || "pending");
    const allowed = {
      pending: new Set(["in_review", "rejected"]),
      in_review: new Set(["shortlisted", "accepted", "rejected"]),
      shortlisted: new Set(["accepted", "rejected"]),
      accepted: new Set(),
      rejected: new Set(),
    };
    if (current !== status && !allowed[current]?.has(status)) return json({ ok: false, message: `Transition impossible (${current} → ${status}).` }, 409);
    const now = Date.now();
    const patch = { status, updatedAt: now, reviewNote: note, reviewedBy: ADMIN_UID };
    await db.ref().update({
      [`jobAdminInbox/${opportunityId}/${candidateUid}/status`]: status,
      [`jobAdminInbox/${opportunityId}/${candidateUid}/updatedAt`]: now,
      [`jobAdminInbox/${opportunityId}/${candidateUid}/reviewNote`]: note,
      [`jobAdminInbox/${opportunityId}/${candidateUid}/reviewedBy`]: ADMIN_UID,
      [`jobApplications/${opportunityId}/${candidateUid}/status`]: status,
      [`jobApplications/${opportunityId}/${candidateUid}/updatedAt`]: now,
      [`jobApplications/${opportunityId}/${candidateUid}/reviewNote`]: note,
      [`jobApplications/${opportunityId}/${candidateUid}/reviewedBy`]: ADMIN_UID,
      [`userJobApplications/${candidateUid}/${opportunityId}/status`]: status,
      [`userJobApplications/${candidateUid}/${opportunityId}/updatedAt`]: now,
    });
    return json({ ok: true, status, message: "Statut de candidature mis à jour." });
  } catch (error) {
    console.error("opportunity review failed", String(error?.code || error?.message || "server_error").slice(0, 100));
    return json({ ok: false, message: "Impossible de mettre à jour la candidature pour le moment." }, 500);
  }
}
