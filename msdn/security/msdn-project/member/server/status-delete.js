// Owner-only status deletion. Uses Firebase Admin so a member can remove their own content
// even if their Pass has expired; it never permits deleting another member's status.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { cloudAccounts } from "./_cloud-accounts.js";
import { destroyCloudMedia } from "./status-cleanup.js";

const DB_ROOT = "msdn/v3";
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" }
});

function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error("Server Firebase non configuré.");
  let serviceAccount;
  try { serviceAccount = JSON.parse(raw); } catch { throw new Error("Configuration Firebase invalide."); }
  return initializeApp({ credential: cert(serviceAccount), databaseURL });
}

export default async function handler(req) {
  if (req.method !== "POST") return json({ ok: false, message: "Méthode non autorisée." }, 405);
  try {
    const authorization = req.headers.get("authorization") || "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    if (!token) return json({ ok: false, message: "Reconnecte-toi puis réessaie." }, 401);
    const app = adminApp();
    const user = await getAuth(app).verifyIdToken(token, true);
    const body = await req.json().catch(() => ({}));
    const statusId = String(body?.statusId || "").trim();
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(statusId)) return json({ ok: false, message: "Identifiant de statut invalide." }, 400);
    const db = getDatabase(app);
    const statusRef = db.ref(`${DB_ROOT}/statuses/${user.uid}/${statusId}`);
    const snapshot = await statusRef.get();
    if (!snapshot.exists()) return json({ ok: false, message: "Ce statut n'existe plus ou a déjà expiré." }, 404);
    const status = snapshot.val() || {};
    if (status.ownerUid !== user.uid) return json({ ok: false, message: "Tu ne peux supprimer que tes propres statuts." }, 403);
    const mediaUrl = String(status.mediaUrl || "");
    const isCloudinaryMedia = /^https:\/\/res\.cloudinary\.com\//i.test(mediaUrl);
    if (isCloudinaryMedia) {
      const accounts = await cloudAccounts(app);
      const deleted = await destroyCloudMedia(mediaUrl, accounts).catch(() => false);
      if (!deleted) {
        return json({ ok: false, message: "Le média n’a pas pu être supprimé du stockage. Le statut est conservé ; réessaie dans un instant." }, 502);
      }
    }
    await statusRef.remove();
    return json({ ok: true, mediaDeleted: isCloudinaryMedia });
  } catch (error) {
    console.error("status-delete", String(error?.message || error).slice(0, 180));
    return json({ ok: false, message: "Le serveur n'a pas pu supprimer ce statut. Réessaie dans un instant." }, 500);
  }
}
