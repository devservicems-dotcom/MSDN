import { createHash } from "node:crypto";
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { hitRateLimit } from "./_ratelimit.js";

const DB_ROOT = "msdn/v3";
const MAX_PROOF = 2000;
const OPEN_STATUSES = new Set(["pending", "processing", "approved"]);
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
const canonicalId = (taskId) => "task_" + createHash("sha256").update(taskId).digest("hex");
function httpUrl(value, max = 2048) {
  const text = String(value || "").trim();
  if (!text || text.length > max) return "";
  try { const url = new URL(text); return url.protocol === "https:" ? url.toString() : ""; } catch { return ""; }
}
function mediaUrl(value, origin) {
  const text = httpUrl(value);
  if (!text) return "";
  const url = new URL(text);
  return url.origin === origin || url.hostname === "res.cloudinary.com" ? text : "";
}
function taskOpen(task, now) {
  const status = String(task?.status || "").toLowerCase();
  if (!task || task.active === false || (status && !["published", "active"].includes(status))) return false;
  const start = Number(task.startsAt) || 0, end = Number(task.endsAt) || 0;
  return (!start || start <= now) && (!end || end >= now);
}
export default async function handler(req) {
  if (req.method !== "POST") return json({ ok: false, message: "Méthode non autorisée." }, 405);
  try {
    const authHeader = req.headers.get("authorization") || "";
    const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
    if (!bearer) return json({ ok: false, message: "Authentification requise." }, 401);
    const app = adminApp();
    const user = await getAuth(app).verifyIdToken(bearer, true);
    if (user.email_verified !== true) return json({ ok: false, message: "Adresse e-mail non vérifiée." }, 403);
    const db = getDatabase(app);
    const limit = await hitRateLimit(db, "taskSubmission", user.uid, { limit: 15, windowMs: 60000 });
    if (!limit.allowed) return json({ ok: false, code: "RATE_LIMIT", message: "Trop de tentatives. Réessaie dans une minute." }, 429);

    const body = await req.json().catch(() => null);
    const taskId = String(body?.taskId || "").trim();
    if (!/^[A-Za-z0-9_-]{1,180}$/.test(taskId)) return json({ ok: false, message: "Identifiant de tâche invalide." }, 400);
    const proof = String(body?.proof || "").trim().slice(0, MAX_PROOF);
    const origin = new URL(req.url).origin;
    const proofUrl = mediaUrl(body?.proofUrl, origin);
    const proofVideoUrl = body?.proofVideoUrl ? mediaUrl(body.proofVideoUrl, origin) : "";
    if (!proof || !proofUrl || (body?.proofVideoUrl && !proofVideoUrl)) return json({ ok: false, message: "La preuve photo et son texte/lien sont obligatoires; les liens doivent être HTTPS." }, 400);

    const now = Date.now();
    const profileRef = db.ref(`${DB_ROOT}/users/${user.uid}`);
    const [profileSnap, taskSnaps] = await Promise.all([
      profileRef.get(),
      Promise.all([
        db.ref(`${DB_ROOT}/publicConfig/tasks/${taskId}`).get(),
        db.ref(`${DB_ROOT}/publicTasks/${taskId}`).get(),
      ]),
    ]);
    if (!profileSnap.exists()) return json({ ok: false, message: "Profil membre introuvable." }, 404);
    const profile = profileSnap.val() || {};
    if (profile.banned === true) return json({ ok: false, message: "Compte bloqué. Contacte le support." }, 403);
    if (String(profile.planStatus || "").toLowerCase() !== "active") return json({ ok: false, message: "Un Pass actif est requis pour soumettre une preuve." }, 403);
    const task = taskSnaps.find((snap) => snap.exists())?.val();
    if (!taskOpen(task, now)) return json({ ok: false, message: "Cette tâche n’est plus disponible." }, 404);
    const audience = String(task.audience || "all").toLowerCase();
    const activePlan = String(profile.planId || profile.planName || "").toLowerCase();
    const planRank = { starter: 1, vip: 2 };
    // Tâches réservées au Partenaire (VIP avec abonnement Partenaire actif et non expiré).
    const pp = profile.partnerPlan || {};
    const partnerExpiresAt = Number(pp.expiresAt || profile.partnerExpiresAt || 0);
    const isPartner = profile.banned !== true && /vip/.test(activePlan) && (profile.partnerStatus === "approved" || profile.partnerApproved === true) && (pp.status === "active" || profile.partnerApproved === true) && Number.isFinite(partnerExpiresAt) && partnerExpiresAt > now;
    if (!isPartner) return json({ ok: false, message: "Les tâches sont réservées à l’abonnement Partenaire actif." }, 403);
    // Tarif par vue selon le niveau réel du membre : Starter 1,5 F, VIP 3 F, Partenaire 4 F.
    const memberTier = "partner";
    const ratePerView = { starter: 1.5, vip: 3, partner: 4 }[memberTier];

    const currentRank = planRank[activePlan] || Object.entries(planRank).find(([plan]) => activePlan.includes(plan))?.[1] || 0;
    if ((planRank[audience] || 0) > currentRank) return json({ ok: false, message: "Cette tâche nécessite un Pass de niveau supérieur." }, 403);

    const startedAt = Number(body?.startedAt), durationSec = Number(body?.durationSec);
    if (!Number.isSafeInteger(startedAt) || startedAt > now + 60000 || startedAt < now - 24 * 60 * 60 * 1000 || !Number.isFinite(durationSec) || durationSec < 15 || durationSec > 24 * 60 * 60) {
      return json({ ok: false, message: "La durée de réalisation de la tâche est invalide." }, 400);
    }
    // Montants en demi-FCFA (entiers) : 1,5 FCFA par vue = 3 demi-FCFA, sans erreur d'arrondi.
    let views = 0, perView = 0, reward = Number(task.reward || 0), rewardHalfFcfa = Math.round(reward * 2);
    if (Number(task.perView) > 0 || ratePerView) {
      views = Number(body?.views);
      perView = ratePerView;
      const maxViews = Math.min(1000000, Math.max(1, Number(task.maxViews || 1000)));
      if (!Number.isSafeInteger(views) || views < 1 || views > maxViews) return json({ ok: false, message: `Le nombre de vues doit être compris entre 1 et ${maxViews}.` }, 400);
      const halfRate = Math.round(perView * 2);
      if (!Number.isSafeInteger(halfRate) || halfRate <= 0) return json({ ok: false, message: "Tarif de la mission invalide." }, 400);
      rewardHalfFcfa = views * halfRate;
      reward = rewardHalfFcfa / 2;
    }
    if (!Number.isSafeInteger(rewardHalfFcfa) || rewardHalfFcfa < 0 || rewardHalfFcfa > 200000000) return json({ ok: false, message: "Récompense invalide." }, 400);

    const submissionsRef = db.ref(`${DB_ROOT}/taskSubmissions/${user.uid}`);
    const previous = await submissionsRef.orderByChild("taskId").equalTo(taskId).get();
    let legacyRejected = [];
    previous.forEach((child) => {
      const item = child.val() || {};
      if (OPEN_STATUSES.has(String(item.status || "pending").toLowerCase())) legacyRejected.push(item);
    });
    if (legacyRejected.length) return json({ ok: false, message: "Cette tâche a déjà une preuve en cours ou validée." }, 409);

    const id = canonicalId(taskId);
    const submissionRef = submissionsRef.child(id);
    const submission = {
      uid: user.uid,
      id,
      taskId,
      taskTitle: String(task.title || "Tâche").slice(0, 160),
      taskAudience: audience,
      submissionSpace: "users",
      reward,
      ...(views ? { views, perView, declaredViews: views, verifiedViews: null } : {}),
      rewardHalfFcfa,
      ...(String(body?.whatsappApp || "") ? { whatsappApp: String(body.whatsappApp).slice(0, 40) } : {}),
      ...(String(body?.verifyCode || "") ? { verifyCode: String(body.verifyCode).slice(0, 80) } : {}),
      ...(String(body?.tiktokUrl || "") ? { tiktokUrl: httpUrl(body.tiktokUrl) } : {}),
      ...(proofVideoUrl ? { proofVideoUrl } : {}),
      proof,
      proofUrl,
      startedAt,
      durationSec: Math.floor(durationSec),
      status: "pending",
      createdAt: now,
      reviewDeadline: now + 24 * 60 * 60 * 1000,
    };
    const transaction = await submissionRef.transaction((current) => {
      if (current && String(current.status || "").toLowerCase() !== "rejected") return undefined;
      const history = Array.isArray(current?.attemptHistory) ? current.attemptHistory.slice(-9) : [];
      if (current) history.push({
        status: "rejected",
        rejectionReason: String(current.rejectionReason || "").slice(0, 500),
        reviewedAt: Number(current.reviewedAt || 0),
        proof: String(current.proof || "").slice(0, MAX_PROOF),
        proofUrl: String(current.proofUrl || "").slice(0, 2048),
        createdAt: Number(current.createdAt || 0),
      });
      return { ...submission, ...(history.length ? { attemptHistory: history } : {}) };
    });
    if (!transaction.committed) return json({ ok: false, message: "Cette tâche a déjà une preuve en cours ou validée." }, 409);
    const { notifyMember, notifyFounder } = await import("./_notify.js");
    await notifyFounder(db, { title: "Nouvelle preuve de tâche", message: "Une preuve de tâche attend ta vérification.", url: "/" });
    await notifyMember(db, user.uid, { title: "Preuve envoyée", message: "Ta preuve est en attente de vérification. Tu seras prévenu du résultat." });
    return json({ ok: true, id, status: "pending", reviewDeadline: submission.reviewDeadline, message: "Preuve envoyée. Elle est en attente de vérification." }, 201);
  } catch (error) {
    console.error("task submission failed", String(error?.code || error?.message || "server_error").slice(0, 100));
    return json({ ok: false, message: "Impossible d’enregistrer la preuve pour le moment. Réessaie plus tard." }, 500);
  }
}
