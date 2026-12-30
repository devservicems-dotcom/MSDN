// Jeton Agora RTC pour un LIVE intégré.
// Sécurité : le certificat Agora reste côté serveur (variables Cloudflare), jamais renvoyé au navigateur.
// Règles : compte connecté et e-mail vérifié, compte non bloqué, live existant et en cours.
// Hôte/invité accepté : publication (Pass actif requis). Spectateur : lecture ; un live privé exige une invitation acceptée.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { msLiveGate } from "./_live-gate.js";

const DB_ROOT = "msdn/v3";
const TOKEN_TTL_SECONDS = 3600;

// uid entier stable (1 à 2^31-2) dérivé de l'identifiant Firebase, pour l'API RTC d'Agora.
function uidFromAccount(account) {
  let h = 2166136261;
  for (let i = 0; i < account.length; i++) { h ^= account.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return (h % 2147483646) + 1;
}
const ROLE_PUBLISHER = 1; // constante Agora RtcRole.PUBLISHER
const ROLE_SUBSCRIBER = 2; // constante Agora RtcRole.SUBSCRIBER

const json = (d, s = 200) => new Response(JSON.stringify(d), {
  status: s,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" }
});

function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON, databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error("Server Firebase non configuré");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL: databaseURL.trim() });
}

export default async function handler(req) {
  if (req.method !== "POST") return json({ message: "Méthode non autorisée." }, 405);
  try {
    const appId = (process.env.AGORA_APP_ID || "").trim();
    const certificate = (process.env.AGORA_APP_CERTIFICATE || "").trim();
    if (!appId || !certificate) {
      return json({ code: "AGORA_NON_CONFIGURE", message: "Diffusion intégrée non configurée. Le live reste disponible via lien externe." }, 503);
    }
    const app = adminApp();
    const h = req.headers.get("authorization") || "", bearer = h.startsWith("Bearer ") ? h.slice(7) : "";
    if (!bearer) return json({ message: "Authentification requise." }, 401);
    const user = await getAuth(app).verifyIdToken(bearer, true);
    if (user.email_verified !== true) return json({ message: "Adresse e-mail non vérifiée." }, 403);

    const body = await req.json().catch(() => ({}));
    const liveId = String(body?.liveId || "");
    const wantsHost = body?.role === "host";
    if (!/^[A-Za-z0-9_-]{5,120}$/.test(liveId)) return json({ message: "Identifiant de live invalide." }, 400);

    const db = getDatabase(app);
    const gate = await msLiveGate(db, user.uid);
    if (!gate.ok) return json({ code: gate.code, message: gate.message }, gate.status);
    const [liveSnap, userSnap] = await Promise.all([
      db.ref(`${DB_ROOT}/lives/${liveId}`).get(),
      db.ref(`${DB_ROOT}/users/${user.uid}`).get()
    ]);
    if (!liveSnap.exists()) return json({ message: "Live introuvable." }, 404);
    if (!userSnap.exists()) return json({ message: "Profil membre introuvable." }, 404);
    const live = liveSnap.val() || {}, profile = userSnap.val() || {};
    if (profile.banned === true) return json({ message: "Compte bloqué." }, 403);
    const isHost = live.hostUid === user.uid;
    // A host may preflight Agora while the room is hidden in "preparing".
    // Viewers and guests can only receive tokens after the room becomes live.
    const hostPreflight = wantsHost && isHost && live.status === "preparing";
    if (live.status !== "live" && !hostPreflight) return json({ message: "Ce live n’est plus en cours." }, 409);

    let role;
    let isGuest = false;
    // Un invité accepté doit pouvoir regarder le direct avant de publier son micro.
    // L'état « accepted » est écrit par l'hôte dans liveGuests/{liveId}/{uid}.
    if (!isHost && live.inviteOnly === true || (wantsHost && !isHost)) {
      const gs = await db.ref(`${DB_ROOT}/liveGuests/${liveId}/${user.uid}`).get();
      isGuest = gs.exists() && gs.val()?.status === "accepted";
    }
    if (wantsHost && !isHost && !isGuest) return json({ message: "Seul l’hôte ou un invité accepté peut diffuser ce live." }, 403);
    if (wantsHost) {
      if (profile.planStatus !== "active") return json({ message: "Un Pass actif est requis pour diffuser." }, 403);
      role = ROLE_PUBLISHER;
    } else {
      if (live.inviteOnly === true && !isHost && !isGuest) return json({ message: "Ce live est réservé sur invitation." }, 403);
      role = ROLE_SUBSCRIBER;
    }

    // Import dynamique : le paquet officiel Agora doit être installé (npm install agora-token).
    // agora-token est un module CommonJS : on prend l'export là où il se trouve réellement.
    let RtcTokenBuilder;
    try {
      const mod = await import("agora-token");
      RtcTokenBuilder = mod.RtcTokenBuilder ?? mod.default?.RtcTokenBuilder ?? mod.default;
    } catch (e) {
      console.error("live-token: import agora-token impossible", e?.code || e?.name);
      return json({ code: "AGORA_PAQUET_MANQUANT", message: "Le paquet agora-token n’est pas installé sur le serveur." }, 500);
    }
    if (!RtcTokenBuilder || typeof RtcTokenBuilder.buildTokenWithUid !== "function") {
      console.error("live-token: RtcTokenBuilder.buildTokenWithUid introuvable");
      return json({ code: "AGORA_API_INCOMPATIBLE", message: "La version installée du paquet agora-token n’expose pas la méthode attendue." }, 500);
    }
        // Agora documente la génération avec un uid entier (buildTokenWithUid). L'uid est dérivé de façon stable de l'identifiant Firebase.
    const uid = uidFromAccount(user.uid);
    let token;
    try {
      token = RtcTokenBuilder.buildTokenWithUid(appId, certificate, liveId, uid, role, TOKEN_TTL_SECONDS, TOKEN_TTL_SECONDS);
    } catch (e) {
      console.error("live-token: génération du jeton impossible", e?.name);
      return json({ code: "AGORA_GENERATION_ECHEC", message: "Le serveur n’a pas pu générer le jeton Agora. Vérifie les deux variables Agora dans Cloudflare." }, 500);
    }
    if (typeof token !== "string" || !token) {
      console.error("live-token: jeton vide");
      return json({ code: "AGORA_JETON_VIDE", message: "Jeton Agora vide généré par le serveur." }, 500);
    }
    return json({ ok: true, appId, channel: liveId, uid, role: wantsHost ? "host" : "viewer", token, expiresIn: TOKEN_TTL_SECONDS });
  } catch (e) {
    console.error("live-token: erreur inattendue", e?.name || "inconnue", e?.code || "");
    const m = String(e?.message || "");
    if (/non configuré/.test(m)) return json({ message: "Service de live non configuré." }, 500);
    return json({ code: "ERREUR_SERVEUR", message: "Jeton de live indisponible pour le moment (erreur serveur, voir les journaux Cloudflare)." }, 500);
  }
}
