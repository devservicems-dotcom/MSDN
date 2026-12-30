// Candidature Partenaire : écriture côté serveur (Admin SDK), donc indépendante des règles de sécurité du client.
// Conditions : compte non bloqué, Pass VIP actif, aucune candidature en attente ou approuvée.
// Première fois : l'espace Partenaire et le badge s'activent automatiquement pour 30 jours, sans validation manuelle.
// Ensuite (période offerte déjà utilisée) : renouvellement payant via payment-initiate.
// Une demande déjà refusée par l'équipe repasse en examen : un refus de modération n'est jamais contourné.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { enqueueNotificationEmail, notifyFounder } from "./_notify.js";
import { pushToUid } from "./_push-helper.js";

const ROOT = "msdn/v3";
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON, databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error("Configuration Firebase serveur manquante.");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL });
}
const clean = (v, max) => String(v ?? "").trim().slice(0, max);

export default async function handler(req) {
  if (req.method !== "POST") return json({ message: "Méthode non autorisée." }, 405);
  try {
    const auth = req.headers.get("authorization") || "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    if (!token) return json({ message: "Connexion requise." }, 401);
    const app = adminApp();
    const identity = await getAuth(app).verifyIdToken(token, true);
    const uid = identity.uid;
    const db = getDatabase(app);
    const profile = (await db.ref(`${ROOT}/users/${uid}`).get()).val() || {};
    if (profile.banned === true || profile.status === "blocked") return json({ message: "Compte bloqué." }, 403);
    const plan = String(profile.planId || profile.planName || "").toLowerCase();
    const vip = profile.planStatus === "active" && /vip/.test(plan);
    if (!vip) return json({ code: "VIP_REQUIS", message: "Un abonnement VIP actif est nécessaire pour candidater." }, 402);

    const body = await req.json().catch(() => ({}));
    const businessName = clean(body.businessName, 100), industry = clean(body.industry, 80), phone = clean(body.phone, 30);
    const website = clean(body.website, 250), description = clean(body.description, 1200);
    if (businessName.length < 2) return json({ message: "Nom de l’activité obligatoire (2 caractères minimum)." }, 422);
    if (!industry) return json({ message: "Choisis un secteur." }, 422);
    if (phone.length < 6) return json({ message: "Téléphone professionnel invalide." }, 422);
    if (description.length < 20) return json({ message: "Décris ton activité (20 caractères minimum)." }, 422);
    if (website && !/^https:\/\/.+/i.test(website)) return json({ message: "Le lien doit commencer par https://." }, 422);
    if (body.acceptRules !== true) return json({ message: "Accepte les règles Partenaire." }, 422);

    const ref = db.ref(`${ROOT}/partnerApplications/${uid}`);
    const old = (await ref.get()).val() || null;
    if (old && String(old.status || "").toLowerCase() !== "rejected") {
      return json({ message: "Une candidature est déjà en cours ou approuvée." }, 409);
    }
    const now = Date.now();
    const firstFree = profile.partnerTrialUsed !== true && !old;
    if (profile.partnerTrialUsed === true) {
      return json({ code: "RENOUVELLEMENT_PAYANT", message: "Ton premier mois Partenaire offert a déjà été utilisé. Renouvelle ton espace pour 4 000 FCFA." }, 409);
    }
    if (firstFree) {
      const expiresAt = now + 30 * 24 * 60 * 60 * 1000;
      const application = {
        uid, name: clean(profile.name || identity.name || "Membre", 100) || "Membre", email: clean(identity.email || profile.email || "", 160),
        businessName, industry, phone, website, description, status: "approved",
        createdAt: now, updatedAt: now, reviewedAt: now, reviewedBy: "auto", reviewNote: "Première activation automatique.",
      };
      await db.ref().update({
        [`${ROOT}/users/${uid}/partnerStatus`]: "approved",
        [`${ROOT}/users/${uid}/partnerApproved`]: true,
        [`${ROOT}/users/${uid}/partnerTrialUsed`]: true,
        [`${ROOT}/users/${uid}/partnerVerifiedBadge`]: true,
        [`${ROOT}/users/${uid}/partnerActivatedAt`]: now,
        [`${ROOT}/users/${uid}/partnerExpiresAt`]: expiresAt,
        [`${ROOT}/users/${uid}/partnerPlan`]: { status: "active", activatedAt: now, expiresAt, amount: 0, currency: "XOF", verifiedBy: "Auto", updatedAt: now },
        [`${ROOT}/partnerApplications/${uid}`]: application,
        [`${ROOT}/notifications/${uid}/partner-approved-${now}`]: { id: `partner-approved-${now}`, title: "Espace Partenaire activé", message: "Ton espace Partenaire et ton badge sont activés gratuitement pour 30 jours. Ensuite : 4 000 FCFA pour 30 jours. Ton abonnement VIP reste indépendant.", type: "partner_application", createdAt: now, read: false },
      });
      await Promise.all([
        pushToUid(db, uid, { title: "Espace Partenaire activé", body: "Ton espace Partenaire et ton badge sont activés gratuitement pour 30 jours.", url: "/utilisateur/" }).catch(() => {}),
        enqueueNotificationEmail(db, uid, { title: "Espace Partenaire activé", message: "Ton espace Partenaire et ton badge sont activés gratuitement pour 30 jours. Ensuite : 4 000 FCFA pour 30 jours. Ton abonnement VIP reste indépendant.", url: "/utilisateur/", app: "MSDN Membres", eventId: `partner-approved:${uid}:${now}` }).catch(() => {}),
      ]);
      return json({ ok: true, activated: true, message: "Espace Partenaire et badge activés gratuitement pour 30 jours.", application });
    }
    const row = {
      uid, name: clean(profile.name || identity.name || "Membre", 100) || "Membre", email: clean(identity.email || profile.email || "", 160),
      businessName, industry, phone, website, description, status: "pending",
      createdAt: old ? now : now, updatedAt: now,
    };
    await ref.set(row);
    await notifyFounder(db, {
      title: "Nouvelle candidature Partenaire",
      message: `${row.name} a envoyé une candidature pour ${row.businessName} (${row.industry}). Une revue est nécessaire.`,
      url: "/fondateur/",
    }).catch(() => {});
    return json({ ok: true, message: "Demande envoyée à l’équipe.", application: row });
  } catch (e) {
    console.error("partner-apply", String(e?.message || e).slice(0, 200));
    return json({ message: "Envoi impossible pour le moment. Réessaie dans un instant." }, 500);
  }
}
