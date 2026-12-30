// Annuaire de messagerie MSDN : renvoie uniquement des champs de profil non sensibles.
// Les e-mails, numéros de téléphone, soldes et données de paiement ne sont jamais exposés.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { hitRateLimit } from "./_ratelimit.js";

const ROOT = "msdn/v3";
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" }
});
function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error("Configuration Firebase serveur manquante.");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL: databaseURL.trim() });
}
function safeAvatar(value) {
  const raw = String(value || "").slice(0, 1200);
  try { const u = new URL(raw); return u.protocol === "https:" ? u.href : ""; } catch { return ""; }
}
export default async function handler(req) {
  if (req.method !== "GET") return json({ ok: false, message: "Méthode non autorisée." }, 405);
  try {
    const app = adminApp();
    const header = req.headers.get("authorization") || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    if (!token) return json({ ok: false, message: "Connexion requise." }, 401);
    const auth = getAuth(app);
    const caller = await auth.verifyIdToken(token, true);
    if (caller.email_verified !== true) return json({ ok: false, message: "Vérifie ton adresse e-mail pour utiliser la messagerie." }, 403);
    const db = getDatabase(app);
    const callerSnap = await db.ref(`${ROOT}/users/${caller.uid}`).get();
    const callerProfile = callerSnap.val() || {};
    if (!callerSnap.exists() || callerProfile.banned === true) return json({ ok: false, message: "Accès à la messagerie indisponible." }, 403);
    const limitState = await hitRateLimit(db, "memberDirectory", caller.uid, { limit: 40, windowMs: 60000 });
    if (!limitState.allowed) return json({ ok: false, message: "Trop de demandes. Réessaie dans une minute." }, 429);

    const url = new URL(req.url);
    const limit = Math.min(50, Math.max(10, Number.parseInt(url.searchParams.get("limit") || "40", 10) || 40));
    const cursor = String(url.searchParams.get("cursor") || "").slice(0, 128);
    const batchSize = Math.max(limit * 3, 120);
    let query = db.ref(`${ROOT}/users`).orderByKey();
    if (cursor) query = query.startAt(cursor, cursor);
    const snap = await query.limitToFirst(batchSize + 1).get();
    const rawRows = [];
    snap.forEach(child => rawRows.push({ uid: String(child.key || ""), profile: child.val() || {} }));
    const candidates = rawRows.filter(({ uid, profile }) =>
      uid && uid !== caller.uid && uid !== cursor &&
      profile.banned !== true && profile.directoryVisible !== false && profile.dmDirectoryVisible !== false
    );
    const page = candidates.slice(0, limit);
    const hasMore = candidates.length > limit || rawRows.length > batchSize;
    const nextCursor = candidates.length > limit
      ? page[page.length - 1]?.uid || ""
      : rawRows.length > batchSize
        ? rawRows[batchSize - 1]?.uid || ""
        : "";

    // EmailVerified est récupéré côté serveur depuis Firebase Auth ; l'adresse e-mail elle-même n'est pas envoyée.
    const rows = [];
    for (let i = 0; i < page.length; i += 5) {
      const batch = await Promise.all(page.slice(i, i + 5).map(async ({ uid, profile }) => {
        let emailVerified = false;
        try { emailVerified = (await auth.getUser(uid)).emailVerified === true; } catch { emailVerified = false; }
        const partner = profile.partnerPlan || {};
        const expiry = Number(partner.expiresAt || profile.partnerExpiresAt || 0);
        const partnerVerified =
          String(profile.planStatus || "").toLowerCase() === "active" &&
          String(profile.partnerStatus || (profile.partnerApproved === true ? "approved" : "")) === "approved" &&
          expiry > Date.now();
        return {
          uid,
          name: String(profile.name || profile.displayName || "Membre MSDN").trim().slice(0, 90) || "Membre MSDN",
          avatar: safeAvatar(profile.avatarUrl),
          country: String(profile.country || "").slice(0, 60),
          profession: String(profile.profession || "").slice(0, 90),
          verified: emailVerified,
          partnerVerified
        };
      }));
      rows.push(...batch);
    }
    return json({ ok: true, users: rows, nextCursor: hasMore ? nextCursor : "", hasMore });
  } catch (error) {
    console.error("member-directory", String(error?.message || error).slice(0, 180));
    return json({ ok: false, message: "Impossible de charger l’annuaire pour le moment." }, 500);
  }
}
