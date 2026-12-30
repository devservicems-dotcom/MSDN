import { createHash } from "node:crypto";
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { hitRateLimit } from "./_ratelimit.js";
import { precheckTaskProof } from "./_ai-proof-review.js";
import { halfRateFromPerView, proofKey as diffuseurProofKey } from "./_diffuseur-rules.js";
import { isActivePartner } from "./_partner-access.js";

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
const canonicalId = (taskKey) => "task_" + createHash("sha256").update(taskKey).digest("hex");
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
    if (task.diffuseurOnly === true || task.sourceCampaignId) return json({ ok: false, message: "Cette campagne se diffuse depuis la rubrique Diffuseur. Les campagnes ne sont pas des Tâches." }, 410);
    const audience = String(task.audience || "all").toLowerCase();
    const activePlan = String(profile.planId || profile.planName || "").toLowerCase();
    const planRank = { starter: 1, vip: 2 };
    // Tâches réservées au Partenaire (VIP avec abonnement Partenaire actif et non expiré).
    const isPartner = isActivePartner(profile, now);
    if (!isPartner) return json({ ok: false, message: "Les tâches sont réservées à l’abonnement Partenaire actif." }, 403);
    const currentRank = planRank[activePlan] || Object.entries(planRank).find(([plan]) => activePlan.includes(plan))?.[1] || 0;
    // Tarif par vue selon le niveau réel du membre : Starter 1,5 F, VIP 3 F, Partenaire 4 F.
    const memberTier = isPartner ? "partner" : currentRank >= 2 ? "vip" : "starter";
    const ratePerView = { starter: 1.5, vip: 3, partner: 4 }[memberTier];
    if ((planRank[audience] || 0) > currentRank) return json({ ok: false, message: "Cette tâche nécessite un Pass de niveau supérieur." }, 403);

    const startedAt = Number(body?.startedAt), durationSec = Number(body?.durationSec);
    if (!Number.isSafeInteger(startedAt) || startedAt > now + 60000 || startedAt < now - 24 * 60 * 60 * 1000 || !Number.isFinite(durationSec) || durationSec < 15 || durationSec > 24 * 60 * 60) {
      return json({ ok: false, message: "La durée de réalisation de la tâche est invalide." }, 400);
    }
    // Montants en demi-FCFA (entiers) : 1,5 FCFA par vue = 3 demi-FCFA, sans erreur d'arrondi.
    let views = 0, perView = 0, reward = Number(task.reward || 0), rewardHalfFcfa = Math.round(reward * 2);
    // Vues exigées seulement pour une tâche à la vue (perView > 0). Le tarif par niveau reste appliqué à ces tâches.
    if (Number(task.perView) > 0) {
      views = Number(body?.views);
      perView = ratePerView;
      const maxViews = Math.min(1000000, Math.max(1, Number(task.maxViews || 1000)));
      if (!Number.isSafeInteger(views) || views < 1 || views > maxViews) return json({ ok: false, message: `Le nombre de vues doit être compris entre 1 et ${maxViews}.` }, 400);
      let halfRate;
      try { halfRate = halfRateFromPerView(perView); } catch { return json({ ok: false, message: "Tarif de la mission invalide." }, 400); }
      rewardHalfFcfa = views * halfRate;
      reward = rewardHalfFcfa / 2;
    }
    if (!Number.isSafeInteger(rewardHalfFcfa) || rewardHalfFcfa < 0 || rewardHalfFcfa > 200000000) return json({ ok: false, message: "Récompense invalide." }, 400);

    // Anti-doublon global : un même lien de preuve ne peut être soumis qu'une seule fois.
    let proofIndexKey = "", proofIndexRef = null;
    if (proofUrl) {
      try { proofIndexKey = diffuseurProofKey(proofUrl); } catch { return json({ ok: false, message: "Lien de preuve invalide." }, 400); }
      // Réservation atomique : deux envois simultanés du même lien ne peuvent pas passer ensemble.
      const indexRef = db.ref(`${DB_ROOT}/proofIndex/${proofIndexKey.replace(/[.#$\[\]\/]/g, "_")}`);
      const reservation = await indexRef.transaction((current) => {
        if (current && String(current.status || "pending").toLowerCase() !== "rejected") return undefined;
        return { uid: user.uid, status: "reserving", at: now };
      });
      if (!reservation.committed) return json({ ok: false, message: "Cette preuve (ce lien) a déjà été soumise." }, 409);
      proofIndexRef = indexRef;
    }
    const submissionsRef = db.ref(`${DB_ROOT}/taskSubmissions/${user.uid}`);
    const repeatEveryHours = task?.sourceCampaignId && Number(task?.repeatEveryHours) === 24 ? 24 : 0;
    const intervalMs = repeatEveryHours * 60 * 60 * 1000;
    const recurrenceAnchorAt = Number(task?.recurrenceAnchorAt || task?.startsAt || task?.publishedAt || task?.createdAt || 0);
    if (repeatEveryHours && (!Number.isSafeInteger(recurrenceAnchorAt) || recurrenceAnchorAt <= 0 || now < recurrenceAnchorAt)) return json({ ok: false, message: "Cette mission récurrente n’a pas encore commencé." }, 409);
    const cycleIndex = repeatEveryHours ? Math.floor((now - recurrenceAnchorAt) / intervalMs) : 0;
    const cycleStartAt = repeatEveryHours ? recurrenceAnchorAt + cycleIndex * intervalMs : 0;
    if (repeatEveryHours && startedAt < cycleStartAt) return json({ ok: false, message: "Commence cette mission pendant le cycle actuel de 24 heures." }, 409);
    const cycleId = repeatEveryHours ? `${taskId}:${cycleIndex}` : taskId;
    const previous = await submissionsRef.orderByChild("taskId").equalTo(taskId).get();
    let blocked = false;
    previous.forEach((child) => {
      const item = child.val() || {}, status = String(item.status || "pending").toLowerCase();
      if (status === "pending" || status === "processing" || (status === "approved" && (!repeatEveryHours || Number(item.cycleIndex) === cycleIndex))) blocked = true;
    });
    if (blocked) return json({ ok: false, message: repeatEveryHours ? "Ta preuve du cycle actuel est déjà en cours ou validée. La prochaine mission sera disponible au prochain cycle de 24 heures." : "Cette tâche a déjà une preuve en cours ou validée." }, 409);
    const id = canonicalId(cycleId);
    const submissionRef = submissionsRef.child(id);
    // Pré-contrôle IA prudent : seuls les cas manifestement non conformes sont refusés.
    // Toute incertitude ou indisponibilité est transmise au Fondateur pour décision.
    const tiktokUrl = httpUrl(body?.tiktokUrl);
    const aiReview = await precheckTaskProof({ task, proof, proofUrl, proofVideoUrl, tiktokUrl, verifyCode: body?.verifyCode });
    const autoRejected = aiReview.decision === "reject";
    const submission = {
      uid: user.uid,
      id,
      taskId,
      taskTitle: String(task.title || "Tâche").slice(0, 160),
      ...(repeatEveryHours ? { cycleIndex, cycleId, cycleStartAt, repeatEveryHours } : {}),
      taskAudience: audience,
      submissionSpace: "users",
      reward,
      ...(views ? { views, perView, declaredViews: views, verifiedViews: null, memberTier } : {}),
      rewardHalfFcfa,
      ...(proofIndexKey ? { proofKey: proofIndexKey } : {}),
      ...(String(body?.whatsappApp || "") ? { whatsappApp: String(body.whatsappApp).slice(0, 40) } : {}),
      ...(String(body?.verifyCode || "") ? { verifyCode: String(body.verifyCode).slice(0, 80) } : {}),
      ...(tiktokUrl ? { tiktokUrl } : {}),
      ...(proofVideoUrl ? { proofVideoUrl } : {}),
      proof,
      proofUrl,
      startedAt,
      durationSec: Math.floor(durationSec),
      status: autoRejected ? "rejected" : "pending",
      aiReview: { decision: aiReview.decision, confidence: aiReview.confidence, reason: String(aiReview.reason || "").slice(0, 450), checks: aiReview.checks || [], model: aiReview.model || null, imageReviewed: aiReview.imageReviewed === true, reviewedAt: now },
      ...(autoRejected ? { rejectionReason: String(aiReview.reason || "Preuve manifestement non conforme.").slice(0, 450), reviewedAt: now, reviewedBy: "gemini-precheck" } : {}),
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
    if (!transaction.committed) {
      if (proofIndexRef) await proofIndexRef.remove().catch(() => {});
      return json({ ok: false, message: "Cette tâche a déjà une preuve en cours ou validée." }, 409);
    }
    if (proofIndexRef) await proofIndexRef.set({ uid: user.uid, id, status: autoRejected ? "rejected" : "pending", at: now });
    const { notifyMember, notifyFounder } = await import("./_notify.js");
    if (autoRejected) {
      await notifyMember(db, user.uid, { title: "Preuve à corriger", message: `L’IA a détecté une non-conformité pour « ${submission.taskTitle} » : ${submission.rejectionReason} Tu peux corriger et soumettre une nouvelle preuve.` });
      return json({ ok: true, id, status: "rejected", reason: submission.rejectionReason, message: "La preuve ne respecte pas clairement une consigne obligatoire. Corrige-la puis soumets-la à nouveau." }, 201);
    }
    await notifyFounder(db, { title: "Preuve à valider", message: `${String(profile.name || "Un membre").slice(0, 60)} a envoyé une preuve pour « ${submission.taskTitle} ». Pré-contrôle IA : ${String(aiReview.reason || "Validation humaine requise.").slice(0, 220)}`, url: "/" });
    await notifyMember(db, user.uid, { title: "Preuve envoyée", message: `Ta preuve pour « ${submission.taskTitle} » a été transmise au Fondateur. La récompense ne sera créditée qu’après sa validation.` });
    return json({ ok: true, id, status: "pending", aiReview: submission.aiReview, reviewDeadline: submission.reviewDeadline, message: "Preuve transmise au Fondateur pour validation. Aucun crédit n’a encore été effectué." }, 201);
  } catch (error) {
    console.error("task submission failed", String(error?.code || error?.message || "server_error").slice(0, 100));
    return json({ ok: false, message: "Impossible d’enregistrer la preuve pour le moment. Réessaie plus tard." }, 500);
  }
}
