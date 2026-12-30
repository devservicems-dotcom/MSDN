// Enregistre un abonnement Web Push pour un compte Fondateur ou Cofondateur.
// Les secrets Firebase et VAPID restent exclusivement côté serveur.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { vapidFingerprint, vapidKeysMatch } from "./_webpush.js";
import { createHash } from "node:crypto";

const DB_ROOT = "msdn/v3";
const json = (d, s = 200) => new Response(JSON.stringify(d), {
  status: s,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error("Firebase non configuré");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL: databaseURL.trim() });
}

function validSubscription(subscription) {
  const endpoint = String(subscription?.endpoint || "");
  try {
    const url = new URL(endpoint);
    return url.protocol === "https:" && !url.username && !url.password && endpoint.length <= 2100
      && /^[A-Za-z0-9_-]{80,100}$/.test(String(subscription?.keys?.p256dh || ""))
      && /^[A-Za-z0-9_-]{20,30}$/.test(String(subscription?.keys?.auth || ""));
  } catch { return false; }
}

export default async function handler(req) {
  if (req.method !== "POST") return json({ message: "Méthode non autorisée." }, 405);

  const publicKey = String(process.env.VAPID_PUBLIC_KEY || "").trim();
  const privateKey = String(process.env.VAPID_PRIVATE_KEY || "").trim();
  const subject = String(process.env.VAPID_SUBJECT || "").trim();
  const subjectValid = subject.startsWith("mailto:")
    ? /^[^\s@]+@[^\s@]+$/.test(subject.slice(7))
    : (() => { try { const u = new URL(subject); return u.protocol === "https:" && !u.username && !u.password; } catch { return false; } })();
  if (!/^[A-Za-z0-9_-]{80,100}$/.test(publicKey) || !/^[A-Za-z0-9_-]{40,50}$/.test(privateKey) || !subjectValid) {
    return json({ code: "PUSH_VAPID_INCOMPLETE", message: "Le service de notifications n’est pas encore prêt. Contacte le Fondateur ou l’assistance." }, 503);
  }
  if (!(await vapidKeysMatch(publicKey, privateKey))) {
    return json({ code: "PUSH_VAPID_PAIR_INVALID", message: "Le service de notifications doit être vérifié avant l’activation." }, 503);
  }

  const authorization = req.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token) return json({ code: "AUTH_REQUIRED", message: "Session absente. Reconnecte-toi à Founder Center." }, 401);

  let app, user;
  try {
    app = adminApp();
    user = await getAuth(app).verifyIdToken(token, true);
  } catch (error) {
    const code = String(error?.code || "");
    console.error("push-subscribe auth", code || error?.name || "error");
    return json({ code: "AUTH_TOKEN_INVALID", message: "La session Firebase est expirée ou invalide. Déconnecte-toi puis reconnecte-toi." }, 401);
  }
  if (user.email_verified !== true && user.cofounder !== true && user.legacyCofounder !== true) {
    return json({ code: "EMAIL_NOT_VERIFIED", message: "Vérifie l’adresse e-mail de ton compte avant d’activer les notifications." }, 403);
  }

  const body = await req.json().catch(() => null);
  const subscription = body?.subscription || null;
  if (!validSubscription(subscription)) {
    return json({ code: "PUSH_SUBSCRIPTION_INVALID", message: "L’abonnement fourni par Chrome est incomplet ou invalide. Recharge la page et réessaie." }, 400);
  }

  const endpoint = String(subscription.endpoint);
  const id = createHash("sha256").update(endpoint).digest("hex").slice(0, 40);
  try {
    const db = getDatabase(app);
    await db.ref(`${DB_ROOT}/pushSubscriptions/${user.uid}/${id}`).set({
      endpoint,
      keys: { p256dh: subscription.keys.p256dh, auth: subscription.keys.auth },
      vapidKey: await vapidFingerprint(publicKey),
      createdAt: Date.now(),
      userAgent: String(req.headers.get("user-agent") || "").slice(0, 200)
    });
    return json({ ok: true });
  } catch (error) {
    console.error("push-subscribe storage", error?.code || error?.name || "error");
    return json({ code: "PUSH_STORAGE_FAILED", message: "Impossible d’enregistrer cet appareil pour le moment. Vérifie ta connexion puis réessaie." }, 503);
  }
}
