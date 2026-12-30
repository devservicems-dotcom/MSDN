import { randomUUID } from "node:crypto";
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { hitRateLimit } from "./_ratelimit.js";

const DB_ROOT = "msdn/v3";
const MAX_PITCH = 1000;
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" },
});
function adminApp() {
  // Vérification serveur indépendante du verrouillage de l'interface.

  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error("Firebase serveur non configuré");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL });
}
const cleanHttps = (value, max = 2048) => {
  const text = String(value || "").trim();
  if (!text) return "";
  if (text.length > max) return null;
  try { const url = new URL(text); return url.protocol === "https:" ? url.href : null; } catch { return null; }
};
const norm = value => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
function deadlineTime(value, end = true) {
  if (value === null || value === undefined || value === "") return 0;
  if (Number.isFinite(Number(value))) {
    const numeric = Number(value);
    return numeric > 0 && numeric < 1e12 ? numeric * 1000 : numeric;
  }
  const text = String(value);
  const dateOnly = /^\d{4}-\d\d-\d\d$/.test(text);
  const parsed = Date.parse(dateOnly ? text + (end ? "T23:59:59.999+01:00" : "T00:00:00+01:00") : text);
  return Number.isFinite(parsed) ? parsed : NaN;
}


function hasActivePartnerAccess(profile, now = Date.now()) {
  const p = profile || {}, partner = p.partnerPlan || {};
  const planId = String(p.planId || '').toLowerCase();
  const approved = p.partnerStatus === 'approved' || p.partnerApproved === true;
  // Keep the server decision identical to the Firebase rules: each supported
  // expiry field is evaluated independently (never let an expired modern
  // value mask a still-valid legacy value, or vice versa).
  const modernExpiry = deadlineTime(partner.expiresAt);
  const legacyExpiry = deadlineTime(p.partnerExpiresAt);
  const modern = partner.status === 'active' && Number.isFinite(modernExpiry) && modernExpiry > now;
  const legacy = p.partnerApproved === true && Number.isFinite(legacyExpiry) && legacyExpiry > now;
  return p.banned !== true && String(p.planStatus || '').toLowerCase() === 'active'
    && /vip/.test(planId) && approved && (modern || legacy);
}

export default async function handler(req) {
  if (req.method !== "POST") return json({ ok: false, error: "Méthode non autorisée.", message: "Méthode non autorisée." }, 405);
  try {
    const authHeader = req.headers.get("authorization") || "";
    const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
    if (!bearer) return json({ ok: false, error: "Authentification requise.", message: "Authentification requise." }, 401);
    const app = adminApp();
    const identity = await getAuth(app).verifyIdToken(bearer, true);
    if (identity.email_verified !== true) return json({ ok: false, error: "Adresse e-mail non vérifiée.", message: "Adresse e-mail non vérifiée." }, 403);
    const db = getDatabase(app);
    const limited = await hitRateLimit(db, "opportunityApply", identity.uid, { limit: 8, windowMs: 60000 });
    if (!limited.allowed) return json({ ok: false, code: "RATE_LIMIT", error: "Trop de candidatures. Réessayez dans une minute.", message: "Trop de candidatures. Réessayez dans une minute." }, 429);

    const body = await req.json().catch(() => null);
    const opportunityId = String(body?.opportunityId || "").trim();
    if (!/^[A-Za-z0-9_-]{1,120}$/.test(opportunityId)) return json({ ok: false, error: "Identifiant d’offre invalide.", message: "Identifiant d’offre invalide." }, 400);
    if (body?.consent !== true) return json({ ok: false, error: "Le consentement explicite est requis.", message: "Le consentement explicite est requis." }, 400);
    const pitch = String(body?.pitch || "").trim();
    if (!pitch || pitch.length > MAX_PITCH) return json({ ok: false, error: `Le pitch doit contenir de 1 à ${MAX_PITCH} caractères.`, message: `Le pitch doit contenir de 1 à ${MAX_PITCH} caractères.` }, 400);
    const portfolio = cleanHttps(body?.portfolio, 500);
    if (portfolio === null) return json({ ok: false, error: "Le portfolio doit être une URL HTTPS valide.", message: "Le portfolio doit être une URL HTTPS valide." }, 400);

    const [profileSnap, offerSnap, skillSnap] = await Promise.all([
      db.ref(`${DB_ROOT}/users/${identity.uid}`).get(),
      db.ref(`${DB_ROOT}/publicOpportunities/${opportunityId}`).get(),
      db.ref(`${DB_ROOT}/skillProfiles/${identity.uid}`).get(),
    ]);
    if (!profileSnap.exists()) return json({ ok: false, error: "Profil membre introuvable.", message: "Profil membre introuvable." }, 404);
    const profile = profileSnap.val() || {};
    if (profile.banned === true) return json({ ok: false, error: "Compte bloqué. Contactez le support.", message: "Compte bloqué. Contactez le support." }, 403);
    if (!hasActivePartnerAccess(profile)) return json({ ok:false, error:"Un Pass VIP actif et un espace Partenaire approuvé et non expiré sont requis pour Skill-to-Job.", message:"Un Pass VIP actif et un espace Partenaire approuvé et non expiré sont requis pour Skill-to-Job." }, 403);
    if (!offerSnap.exists()) return json({ ok: false, error: "Offre introuvable.", message: "Offre introuvable." }, 404);
    const offer = offerSnap.val() || {};
    if (String(offer.status || "").toLowerCase() !== "published") return json({ ok: false, error: "Cette offre n’accepte plus de candidatures.", message: "Cette offre n’accepte plus de candidatures." }, 409);
    if ((offer.applicationMode || offer.applicationMethod) !== "internal") return json({ ok: false, error: "Cette offre utilise un lien de candidature externe.", message: "Cette offre utilise un lien de candidature externe." }, 409);
    const now = Date.now();
    const publishAt = offer.publishAt ? deadlineTime(offer.publishAt, false) : offer.startDate ? deadlineTime(offer.startDate, false) : 0;
    const deadline = deadlineTime(offer.deadline || offer.endDate);
    if ((Number.isFinite(publishAt) && publishAt > now) || (Number.isFinite(deadline) && deadline > 0 && deadline < now)) return json({ ok: false, error: "La période de candidature n’est pas ouverte.", message: "La période de candidature n’est pas ouverte." }, 409);
    if (Number.isNaN(deadline)) return json({ ok: false, error: "La date limite de l’offre est invalide. Contactez le Fondateur.", message: "La date limite de l’offre est invalide. Contactez le Fondateur." }, 409);

    const skillProfile = skillSnap.val() || {};
    const skills = Array.isArray(skillProfile.skills) ? skillProfile.skills.map(x => String(x).trim()).filter(Boolean).slice(0, 20) : [];
    const required = Array.isArray(offer.skills) ? offer.skills.map(String).filter(Boolean).slice(0, 20) : [];
    const have = new Set(skills.map(norm));
    const missing = required.filter(x => !have.has(norm(x)));
    if (missing.length) return json({ ok: false, error: `Complétez votre profil de compétences avant de candidater : ${missing.slice(0, 5).join(", ")}.`, message: `Compétences manquantes : ${missing.slice(0, 5).join(", ")}.` }, 400);

    const applicationRef = db.ref(`${DB_ROOT}/jobApplications/${opportunityId}/${identity.uid}`);
    if ((await applicationRef.get()).exists()) return json({ ok: false, error: "Une candidature existe déjà pour cette offre.", message: "Une candidature existe déjà pour cette offre." }, 409);
    const lockRef = db.ref(`${DB_ROOT}/jobApplicationLocks/${opportunityId}/${identity.uid}`);
    const token = randomUUID();
    const lock = await lockRef.transaction(current => (!current || now - Number(current.createdAt || 0) > 120000) ? { token, createdAt: now } : undefined);
    if (!lock.committed) return json({ ok: false, error: "Une candidature est déjà en cours d’enregistrement.", message: "Une candidature est déjà en cours d’enregistrement." }, 409);
    try {
      if ((await applicationRef.get()).exists()) return json({ ok: false, error: "Une candidature existe déjà pour cette offre.", message: "Une candidature existe déjà pour cette offre." }, 409);
      const application = {
        uid: identity.uid,
        opportunityId,
        opportunityTitle: String(offer.title || "Opportunité").slice(0, 160),
        origin: String(offer.origin || (offer.external ? "Externe" : "MSDN")).slice(0, 30),
        name: String(profile.name || identity.name || "Membre").slice(0, 100),
        skills,
        profileTitle: String(skillProfile.title || "").slice(0, 100),
        level: String(skillProfile.level || "").slice(0, 40),
        area: String(skillProfile.area || "").slice(0, 100),
        pitch,
        ...(portfolio ? { portfolio } : {}),
        consent: true,
        consentAt: now,
        status: "pending",
        createdAt: now,
        updatedAt: now,
      };
      const mine = { opportunityId, title: application.opportunityTitle, origin: application.origin, status: "pending", createdAt: now, updatedAt: now };
      await db.ref().update({
        [`${DB_ROOT}/jobApplications/${opportunityId}/${identity.uid}`]: application,
        [`${DB_ROOT}/jobAdminInbox/${opportunityId}/${identity.uid}`]: application,
        [`${DB_ROOT}/userJobApplications/${identity.uid}/${opportunityId}`]: mine,
      });
      {
        const { notifyMember, notifyFounder } = await import("./_notify.js");
        await notifyFounder(db, { title: "Nouvelle candidature", message: "Un membre a envoyé une candidature à examiner.", url: "/" });
        await notifyMember(db, identity.uid, { title: "Candidature envoyée", message: "Ta candidature est enregistrée. Aucune réponse ni embauche n’est garantie." });
      }
      return json({ ok: true, status: "pending", message: "Candidature enregistrée. Aucune réponse ni embauche n’est garantie." }, 201);
    } finally {
      const currentLock = await lockRef.get();
      if (currentLock.val()?.token === token) await lockRef.set(null);
    }
  } catch (error) {
    console.error("opportunity apply failed", String(error?.code || error?.message || "server_error").slice(0, 100));
    return json({ ok: false, error: "Impossible d’enregistrer la candidature pour le moment. Réessayez plus tard.", message: "Impossible d’enregistrer la candidature pour le moment. Réessayez plus tard." }, 500);
  }
}
