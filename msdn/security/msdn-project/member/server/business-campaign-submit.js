

import { randomUUID } from "node:crypto";
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { hitRateLimit } from "./_ratelimit.js";

function hasActivePartnerAccess(profile, now = Date.now()) {
  const p = profile || {}, partner = p.partnerPlan || {};
  const planId = String(p.planId || '').toLowerCase();
  const approved = p.partnerStatus === 'approved' || p.partnerApproved === true;
  const active = partner.status === 'active' || p.partnerApproved === true;
  const expiresAt = Number(partner.expiresAt || p.partnerExpiresAt || 0);
  return p.banned !== true && String(p.planStatus || '').toLowerCase() === 'active'
    && /vip/.test(planId) && approved && active && Number.isFinite(expiresAt) && expiresAt > now;
}

const ADMIN_UID = "8hq8VLvE3VXVPNANM6kyuWmw4k43";
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" },
});
function adminApp() {
  // La fonction complète est définie après adminApp.

  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error("Firebase serveur non configuré");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL });
}
function https(value, max) {
  const text = String(value || "").trim();
  if (!text) return "";
  if (text.length > max) return null;
  try { const url = new URL(text); return url.protocol === "https:" ? url.href : null; } catch { return null; }
}
function dateBound(value, end = false) {
  const text = String(value || "");
  if (!/^\d{4}-\d\d-\d\d$/.test(text)) return NaN;
  return Date.parse(`${text}${end ? "T23:59:59.999+01:00" : "T00:00:00.000+01:00"}`);
}

export default async function handler(req) {
  if (req.method !== "POST") return json({ ok: false, error: "Méthode non autorisée." }, 405);
  try {
    const authHeader = req.headers.get("authorization") || "";
    const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
    if (!bearer) return json({ ok: false, error: "Authentification requise." }, 401);
    const app = adminApp();
    const identity = await getAuth(app).verifyIdToken(bearer, true);
    if (identity.uid === ADMIN_UID) return json({ ok: false, error: "Le Fondateur ne peut pas soumettre une campagne membre." }, 403);
    if (identity.email_verified !== true) return json({ ok: false, error: "Adresse e-mail non vérifiée." }, 403);
    const db = getDatabase(app);
    const rate = await hitRateLimit(db, "businessCampaignSubmit", identity.uid, { limit: 5, windowMs: 60 * 60 * 1000 });
    if (!rate.allowed) return json({ ok: false, error: "Limite de soumission atteinte. Réessayez plus tard." }, 429);
    const body = await req.json().catch(() => null);
    const campaignId = String(body?.campaignId || "").trim();
    if (!/^[A-Za-z0-9_-]{1,120}$/.test(campaignId)) return json({ ok: false, error: "Identifiant de campagne invalide." }, 400);
    const [userSnap, campaignSnap] = await Promise.all([
      db.ref(`msdn/v3/users/${identity.uid}`).get(),
      db.ref(`msdn/v3/businessOs/${identity.uid}/campaigns/${campaignId}`).get(),
    ]);
    if (!userSnap.exists() || userSnap.val()?.banned === true) return json({ ok: false, error: "Compte indisponible." }, 403);
    if (!hasActivePartnerAccess(userSnap.val())) return json({ ok:false, error:"Un Pass VIP actif et un espace Partenaire approuvé et non expiré sont requis." }, 403);
    if (!campaignSnap.exists()) return json({ ok: false, error: "Campagne introuvable dans votre espace privé." }, 404);
    const c = campaignSnap.val() || {};
    if (["done", "cancelled"].includes(String(c.status || ""))) return json({ ok: false, error: "Une campagne terminée ou annulée ne peut pas être soumise." }, 409);
    const title = String(c.title || "").trim(), channel = String(c.channel || "").trim(), audience = String(c.audience || "").trim(), content = String(c.content || "").trim();
    const startAt = dateBound(c.startDate), endAt = dateBound(c.endDate, true), budget = Number(c.budget);
    const imageUrl = https(c.imageUrl, 2048), videoUrl = https(c.videoUrl, 2048);
    if (!title || title.length > 140 || !channel || channel.length > 80 || !audience || audience.length > 200 || !content || content.length > 2000) return json({ ok: false, error: "Complétez le titre, le canal, le public visé et le texte (limites de longueur appliquées)." }, 400);
    if (!Number.isFinite(startAt) || !Number.isFinite(endAt) || endAt < startAt) return json({ ok: false, error: "Dates de campagne invalides." }, 400);
    if (!Number.isSafeInteger(budget) || budget <= 0 || budget > 1000000000) return json({ ok: false, error: "Budget prévu obligatoire : indique un montant supérieur à 0 FCFA." }, 400);
    if (imageUrl === null || videoUrl === null) return json({ ok: false, error: "Les médias doivent utiliser des liens HTTPS valides." }, 400);

    const guardRef = db.ref(`msdn/v3/businessCampaignRequestLocks/${identity.uid}/${campaignId}`);
    const requestId = db.ref(`msdn/v3/businessCampaignRequests/${identity.uid}`).push().key;
    const token = randomUUID(), now = Date.now();
    const guard = await guardRef.transaction(current => {
      if (current && ["pending", "approved"].includes(current.status)) return undefined;
      return { token, requestId, status: "pending", requestedAt: now };
    });
    if (!guard.committed || guard.snapshot.val()?.token !== token) return json({ ok: false, error: "Une demande est déjà en attente ou cette campagne a déjà été validée." }, 409);
    const request = { uid: identity.uid, campaignId, title, channel, audience, content, imageUrl, videoUrl, startAt, endAt, budget, requestedAt: now, status: "pending" };
    try {
      await db.ref().update({
        [`msdn/v3/businessCampaignRequests/${identity.uid}/${requestId}`]: request,
        [`msdn/v3/businessCampaignRequestLocks/${identity.uid}/${campaignId}`]: { token, requestId, status: "pending", requestedAt: now },
        [`msdn/v3/businessOs/${identity.uid}/campaigns/${campaignId}/status`]: "submitted",
        [`msdn/v3/businessOs/${identity.uid}/campaigns/${campaignId}/approvalRequestId`]: requestId,
        [`msdn/v3/businessOs/${identity.uid}/campaigns/${campaignId}/updatedAt`]: new Date(now).toISOString(),
      });
    } catch (error) {
      const current = await guardRef.get();
      if (current.val()?.token === token) await guardRef.set(null);
      throw error;
    }
    {
      const { notifyMember, notifyFounder } = await import("./_notify.js");
      await notifyFounder(db, { title: "Nouvelle campagne à examiner", message: `${String(userSnap.val()?.name || "Un membre").slice(0, 60)} a soumis « ${title} » pour validation.`, url: "/" });
      await notifyMember(db, identity.uid, { title: "Campagne transmise", message: `La campagne « ${title} » a été transmise au Fondateur. Elle sera publiée après validation.` });
    }
    return json({ ok: true, requestId, status: "pending", message: "Demande transmise au Fondateur. Aucun achat ni publication automatique." }, 201);
  } catch (error) {
    console.error("business campaign submit failed", String(error?.code || error?.message || "server_error").slice(0, 100));
    return json({ ok: false, error: "Impossible de soumettre cette campagne pour le moment." }, 500);
  }
}
