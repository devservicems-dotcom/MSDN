// Supprime de Cloudinary la vidéo d'écran d'une preuve, une fois la preuve vérifiée (Fondateur uniquement).
// Évite de saturer l'espace gratuit. Variables : CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { createHash } from "node:crypto";

const DB_ROOT = "msdn/v3";
const ADMIN_UID = process.env.ADMIN_UID || "8hq8VLvE3VXVPNANM6kyuWmw4k43";
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON, databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error("Server Firebase non configuré");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL });
}
const sign = (p, secret) => createHash("sha1").update(Object.keys(p).sort().map(k => `${k}=${p[k]}`).join("&") + secret).digest("hex");

export default async function handler(req) {
  try {
    if (req.method !== "POST") return json({ message: "Méthode non autorisée." }, 405);
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME, apiKey = process.env.CLOUDINARY_API_KEY, apiSecret = process.env.CLOUDINARY_API_SECRET;
    if (!cloudName || !apiKey || !apiSecret) return json({ message: "Cloudinary non configuré.", code: "CLOUDINARY_NON_CONFIGURE" }, 503);
    const h = req.headers.get("authorization") || "", t = h.startsWith("Bearer ") ? h.slice(7) : "";
    if (!t) return json({ message: "Connexion requise." }, 401);
    const app = adminApp(), u = await getAuth(app).verifyIdToken(t, true);
    if (u.uid !== ADMIN_UID) return json({ message: "Réservé au Fondateur." }, 403);
    const b = await req.json().catch(() => ({}));
    const uid = String(b.uid || ""), id = String(b.id || "");
    if (!/^[A-Za-z0-9_-]{6,128}$/.test(uid) || !/^[A-Za-z0-9_-]{6,128}$/.test(id)) return json({ message: "Référence invalide." }, 400);
    const db = getDatabase(app), path = `${DB_ROOT}/taskSubmissions/${uid}/${id}`;
    const sub = (await db.ref(path).get()).val();
    if (!sub) return json({ message: "Preuve introuvable." }, 404);
    if (sub.status === "pending") return json({ message: "Vérifie ou refuse la preuve avant de supprimer la vidéo." }, 409);
    const url = String(sub.proofVideoUrl || "");
    if (!url) return json({ ok: true, deleted: false });
    // https://res.cloudinary.com/<cloud>/video/upload/v123/msdn/preuves-video/<publicId>.mp4
    const m = new RegExp(`^https://res\\.cloudinary\\.com/${cloudName}/video/upload/(?:v\\d+/)?(msdn/preuves-video/[A-Za-z0-9_-]+)\\.[A-Za-z0-9]+$`).exec(url);
    if (!m) return json({ message: "Adresse de vidéo non reconnue." }, 400);
    const publicId = m[1], timestamp = Math.floor(Date.now() / 1000);
    const fd = new URLSearchParams({ public_id: publicId, timestamp: String(timestamp), api_key: apiKey, invalidate: "true", signature: sign({ public_id: publicId, timestamp, invalidate: "true" }, apiSecret) });
    const r = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/video/destroy`, { method: "POST", body: fd });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !["ok", "not found"].includes(j.result)) return json({ message: j?.error?.message || "Suppression refusée par Cloudinary.", code: "CLOUDINARY_DELETE" }, 502);
    await db.ref(path).update({ proofVideoUrl: null, proofVideoDeleted: true, proofVideoDeletedAt: Date.now() });
    return json({ ok: true, deleted: true });
  } catch (e) {
    console.error("cloud-delete", e?.message || e);
    return json({ message: "Suppression impossible pour le moment.", code: String(e?.code || "ERREUR_SERVEUR").slice(0, 60) }, 500);
  }
}
