// Suspension et réactivation d'un compte membre — RÉSERVÉ au fondateur principal, double authentification si activée.
// Le champ users/<uid>/banned est déjà respecté par l'espace Membres et par les retraits.
// Chaque action est journalisée avec son motif.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { enqueueNotificationEmail } from "../../member/server/_notify.js";
import { pushToUid } from "./_push-helper.js";
import { FOUNDER_UID } from "./_team.js";
import { enforceTotp } from "./_totp.js";

const DB_ROOT = "msdn/v3";
const UID_RE = /^[A-Za-z0-9_-]{5,128}$/;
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
    const h = req.headers.get("authorization") || "", bearer = h.startsWith("Bearer ") ? h.slice(7) : "";
    if (!bearer) return json({ ok: false, message: "Authentification requise." }, 401);
    const user = await getAuth(app).verifyIdToken(bearer, true);
    const founderUid = FOUNDER_UID;
    if (!founderUid || user.uid !== founderUid) return json({ ok: false, code: "FORBIDDEN", message: "Action réservée au fondateur principal." }, 403);
    const db = getDatabase(app);
    const totp = await enforceTotp(db, user.uid);
    if (totp) return totp;

    const body = await req.json().catch(() => ({}));
    const uid = String(body.uid || "").trim();
    const action = body.action === "reactivate" ? "reactivate" : body.action === "suspend" ? "suspend" : "";
    const reason = String(body.reason || "").trim();
    if (!UID_RE.test(uid)) return json({ ok: false, message: "Identifiant membre invalide." }, 400);
    if (!action) return json({ ok: false, message: "Action inconnue." }, 400);
    if (reason.length < 5 || reason.length > 200) return json({ ok: false, message: "Indique un motif (5 à 200 caractères)." }, 400);

    const profileRef = db.ref(`${DB_ROOT}/users/${uid}`);
    const before = (await profileRef.get()).val();
    if (!before || typeof before !== "object") return json({ ok: false, message: "Membre introuvable." }, 404);
    const wasBanned = before.banned === true;
    const now = Date.now();
    if ((action === "suspend") === wasBanned) {
      return json({ ok: false, message: action === "suspend" ? "Ce compte est déjà suspendu." : "Ce compte n’est pas suspendu." }, 409);
    }
    const update = action === "suspend"
      ? { banned: true, bannedAt: now, bannedReason: reason.slice(0, 200), bannedBy: user.uid }
      : { banned: false, reactivatedAt: now, reactivatedBy: user.uid, reactivationReason: reason.slice(0, 200) };
    await profileRef.update(update);

    await db.ref(`${DB_ROOT}/adminAudit`).push({
      type: action === "suspend" ? "account_suspended" : "account_reactivated", uid, reason: reason.slice(0, 200), by: user.uid, at: now
    });
    await db.ref(`msdn/v3/notifications/${uid}`).push({
      title: action === "suspend" ? "Compte suspendu" : "Compte réactivé",
      message: action === "suspend" ? "Ton accès est temporairement suspendu. Contacte le support pour une vérification." : "Ton compte est de nouveau actif.",
      createdAt: now, read: false
    });
    await Promise.all([
      pushToUid(db, uid, { title: action === "suspend" ? "Compte suspendu" : "Compte réactivé", body: action === "suspend" ? `Motif : ${reason.slice(0, 120)}. Contacte le support.` : "Ton compte est de nouveau actif.", url: "/utilisateur/" }).catch(() => {}),
      enqueueNotificationEmail(db, uid, { title: action === "suspend" ? "Compte suspendu" : "Compte réactivé", message: action === "suspend" ? `Ton accès est temporairement suspendu. Motif communiqué : ${reason.slice(0, 180)}. Contacte le support pour une vérification.` : "Ton compte est de nouveau actif.", url: "/utilisateur/", app: "MSDN Membres", eventId: `account-${action}:${uid}:${now}` }).catch(() => {}),
    ]);
    return json({ ok: true, uid, banned: action === "suspend" });
  } catch (e) {
    return json({ ok: false, message: "Action impossible pour le moment." }, 500);
  }
}
