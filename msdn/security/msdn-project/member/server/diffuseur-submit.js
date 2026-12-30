import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { hitRateLimit } from "./_ratelimit.js";
import { RATE_HALF_FCFA, publicationKey, proofIndexKey, validateProofInput, validateRulesAccepted, dailyStatusCode, todayKey } from "./_diffuseur-rules.js";

const DB_ROOT = "msdn/v3";
const PER_VIEW_FCFA = { starter: 1.5, vip: 3, partner: 4 };
// Une réservation « reserving » plus ancienne que ce délai est considérée abandonnée (panne en cours de route) et peut être reprise.
const STALE_RESERVATION_MS = 10 * 60 * 1000;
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
// Niveau réel du membre : Partenaire (VIP + abonnement Partenaire actif et non expiré), sinon VIP, sinon Starter.
function tierOf(profile, now) {
  const pp = profile.partnerPlan || {};
  const exp = Number(pp.expiresAt || profile.partnerExpiresAt || 0);
  const plan = String(profile.planId || profile.planName || "").toLowerCase();
  const partner = /vip/.test(plan) && (profile.partnerStatus === "approved" || profile.partnerApproved === true) && (pp.status === "active" || profile.partnerApproved === true) && Number.isFinite(exp) && exp > now;
  if (partner) return "partner";
  if (/vip/.test(plan)) return "vip";
  if (/starter/.test(plan)) return "starter";
  return "";
}
const isStale = (cur, now) => cur && String(cur.status || "") === "reserving" && Number(cur.at || 0) < now - STALE_RESERVATION_MS;

export default async function handler(req) {
  if (req.method !== "POST") return json({ ok: false, message: "Méthode non autorisée." }, 405);
  try {
    const bearer = (req.headers.get("authorization") || "").startsWith("Bearer ") ? req.headers.get("authorization").slice(7) : "";
    if (!bearer) return json({ ok: false, message: "Authentification requise." }, 401);
    const app = adminApp();
    const user = await getAuth(app).verifyIdToken(bearer, true);
    if (user.email_verified !== true) return json({ ok: false, message: "Adresse e-mail non vérifiée." }, 403);
    const db = getDatabase(app);
    const limit = await hitRateLimit(db, "diffuseurSubmission", user.uid, { limit: 15, windowMs: 60000 });
    if (!limit.allowed) return json({ ok: false, code: "RATE_LIMIT", message: "Trop de tentatives. Réessaie dans une minute." }, 429);

    const body = await req.json().catch(() => null);
    const campaignId = String(body?.campaignId || "").trim();
    if (!/^[A-Za-z0-9_-]{1,180}$/.test(campaignId)) return json({ ok: false, message: "Campagne invalide." }, 400);
    // Pièce justificative : vidéo d'enregistrement d'écran, envoyée au stockage MSDN (Cloudinary, HTTPS).
    const proofVideoUrl = String(body?.proofVideoUrl || "").trim();
    if (!/^https:\/\/res\.cloudinary\.com\/[A-Za-z0-9_-]+\/video\/upload\/[A-Za-z0-9_\-./%]+$/i.test(proofVideoUrl) || proofVideoUrl.length > 500) return json({ ok: false, message: "Envoie la vidéo de ta publication (enregistrement d’écran)." }, 400);
    // Réseau social + lien public de la publication (obligatoire sauf canal privé, ex. WhatsApp).
    const proof = validateProofInput(body);
    if (!proof.ok) return json({ ok: false, message: proof.message }, 400);
    const { platform, publicationUrl } = proof.value;
    const rules = validateRulesAccepted(body);
    if (!rules.ok) return json({ ok: false, message: rules.message }, 400);
    // Vues lues dans la vidéo par le Fondateur : 0 = non déclaré par le membre.
    const rawViews = body?.declaredViews;
    const declaredViews = rawViews === undefined || rawViews === null || rawViews === "" ? 0 : Number(rawViews);
    if (!Number.isSafeInteger(declaredViews) || declaredViews < 0 || declaredViews > 1000000) return json({ ok: false, message: "Nombre de vues invalide." }, 400);

    const now = Date.now();
    // Statut WhatsApp du jour : le code doit être celui de ce membre, cette campagne et ce jour.
    const statusCode = String(body?.statusCode || "").trim().toUpperCase();
    const statusDay = todayKey(now);
    if (statusCode !== dailyStatusCode(user.uid, campaignId, statusDay)) return json({ ok: false, message: "Code du jour incorrect ou absent. Publie ton statut WhatsApp avec le code du jour, puis recopie-le ici." }, 400);
    const [profileSnap, campSnap] = await Promise.all([
      db.ref(`${DB_ROOT}/users/${user.uid}`).get(),
      db.ref(`${DB_ROOT}/publicConfig/campaigns/${campaignId}`).get(),
    ]);
    if (!profileSnap.exists()) return json({ ok: false, message: "Profil membre introuvable." }, 404);
    const profile = profileSnap.val() || {};
    if (profile.banned === true) return json({ ok: false, message: "Compte bloqué. Contacte le support." }, 403);
    if (String(profile.planStatus || "").toLowerCase() !== "active") return json({ ok: false, message: "Un Pass actif est requis." }, 403);
    const tier = tierOf(profile, now);
    if (!tier) return json({ ok: false, message: "Ton abonnement ne donne pas accès au Diffuseur." }, 403);

    const campaign = campSnap.exists() ? campSnap.val() : null;
    const status = String(campaign?.status || "").toLowerCase();
    const open = campaign && campaign.active !== false && (status === "published" || status === "active")
      && (!Number(campaign.startsAt) || Number(campaign.startsAt) <= now) && (!Number(campaign.endsAt) || Number(campaign.endsAt) >= now);
    if (!open) return json({ ok: false, message: "Cette campagne n’est pas ouverte." }, 404);
    if (campaign.budgetMode !== "manual" && Number(campaign.budget ?? 0) > 0 && typeof campaign.budgetRemainingFcfa === "number" && campaign.budgetRemainingFcfa <= 0) return json({ ok: false, message: "Le budget de cette campagne est épuisé. Aucune nouvelle preuve n’est acceptée." }, 409);

    // Une seule preuve par membre et par campagne ; pour une campagne « chaque jour », une preuve par jour (fuseau de Niamey).
    const cycle = String(campaign.cycle || "once") === "daily" ? "daily" : "once";
    const period = cycle === "daily" ? new Date(now + 3600000).toISOString().slice(0, 10) : "once";
    const partRef = db.ref(`${DB_ROOT}/diffuseurParticipation/${campaignId}/${period}/${user.uid}`);
    const reservationId = `dif_${now}_${Math.random().toString(36).slice(2, 10)}`;
    const partTx = await partRef.transaction((current) => {
      if (!current || isStale(current, now)) return { status: "reserving", at: now, id: reservationId };
      return undefined;
    });
    if (!partTx.committed) return json({ ok: false, message: cycle === "daily" ? "Tu as déjà envoyé une preuve pour cette campagne aujourd’hui. Reviens demain." : "Tu as déjà envoyé une preuve pour cette campagne." }, 409);
    // Annule uniquement NOTRE réservation (identifiée par reservationId), jamais une preuve déjà enregistrée.
    const releaseReservations = async (indexRef) => {
      await partRef.transaction((c) => (c && c.id === reservationId ? null : undefined)).catch(() => {});
      if (indexRef) await indexRef.transaction((c) => (c && c.id === reservationId ? null : undefined)).catch(() => {});
    };

    // Anti-doublon sur l'URL canonique de la publication (sinon, pour un canal privé, sur la vidéo de preuve).
    const canonical = publicationUrl ? `pub:${publicationKey(publicationUrl)}` : `vid:${publicationKey(proofVideoUrl)}`;
    const key = await proofIndexKey(canonical);
    const indexRef = db.ref(`${DB_ROOT}/proofIndex/${key}`);
    const reservation = await indexRef.transaction((current) => {
      if (current && String(current.status || "pending").toLowerCase() !== "rejected" && !isStale(current, now)) return undefined;
      return { uid: user.uid, status: "reserving", at: now, id: reservationId };
    });
    if (!reservation.committed) { await releaseReservations(null); return json({ ok: false, message: "Ce lien de publication a déjà été envoyé." }, 409); }

    const id = `dif_${now}_${Math.random().toString(36).slice(2, 10)}`;
    const submission = {
      id, uid: user.uid, campaignId,
      campaignTitle: String(campaign.title || "Campagne").slice(0, 160),
      memberName: String(profile.name || user.name || "Membre").slice(0, 120),
      memberEmail: String(user.email || "").slice(0, 160),
      tier, perViewFcfa: PER_VIEW_FCFA[tier], rateHalfFcfa: RATE_HALF_FCFA[tier],
      platform, publicationUrl, declaredViews, verifiedViews: null,
      proofUrl: publicationUrl || proofVideoUrl, proofVideoUrl, proofKey: key,
      status: "pending", createdAt: now, submissionSpace: "users", rulesAcceptedAt: now, statusCode, statusDay,
    };
    // Écritures en séquence : en cas d'échec, on retire ce qui a été écrit pour cette soumission et on libère les réservations.
    let submissionWritten = false;
    try {
      await db.ref(`${DB_ROOT}/diffuseurSubmissions/${user.uid}/${id}`).set(submission);
      submissionWritten = true;
      await indexRef.set({ uid: user.uid, id, status: "pending", at: now });
      await partRef.set({ id, status: "pending", at: now });
    } catch (error) {
      if (submissionWritten) await db.ref(`${DB_ROOT}/diffuseurSubmissions/${user.uid}/${id}`).remove().catch(() => {});
      await releaseReservations(indexRef);
      throw error;
    }
    const { notifyFounder, notifyMember } = await import("./_notify.js");
    await notifyFounder(db, { title: "Preuve Diffuseur à valider", message: `Une preuve de « ${submission.campaignTitle} » attend la vérification des vues.`, url: "/" }).catch(() => {});
    await notifyMember(db, user.uid, { title: "Preuve envoyée", message: `Ta preuve pour « ${submission.campaignTitle} » a été transmise. Le gain sera crédité après vérification des vues.` }).catch(() => {});
    return json({ ok: true, id, status: "pending", message: "Preuve transmise. Le gain sera calculé après vérification humaine des vues." }, 201);
  } catch (error) {
    console.error("diffuseur submission failed", String(error?.code || error?.message || "server_error").slice(0, 100));
    return json({ ok: false, message: "Impossible d’enregistrer la preuve pour le moment. Réessaie plus tard." }, 500);
  }
}
