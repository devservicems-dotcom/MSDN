// Statuts éphémères : durée choisie par le Fondateur (24 h par défaut). À expiration, le média est supprimé de Cloudinary puis le statut est retiré.
// Exécutée par la tâche planifiée du Worker (toutes les 5 minutes).
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getDatabase } from "./_cloudflare-database.js";
import { createHash } from "node:crypto";
import { cloudAccounts } from "./_cloud-accounts.js";
import { readRetention, retentionMs } from "./_status-retention.js";

const DB_ROOT = "msdn/v3";
export const STATUS_TTL_MS = 24 * 60 * 60 * 1000;
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const GIVE_UP_AFTER_MS = 24 * 60 * 60 * 1000;

function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON, databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error("Configuration Firebase serveur manquante.");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL });
}
const sign = (p, secret) => createHash("sha1").update(Object.keys(p).sort().map(k => `${k}=${p[k]}`).join("&") + secret).digest("hex");

export async function destroyCloudMedia(url, accounts) {
  const m = /^https:\/\/res\.cloudinary\.com\/([A-Za-z0-9_-]+)\/(image|video)\/upload\/(?:v\d+\/)?(.+)\.[A-Za-z0-9]+$/.exec(String(url || ""));
  if (!m) return true;
  const acc = accounts.find(a => a.cloudName === m[1]);
  if (!acc) return false;
  const publicId = m[3], resourceType = m[2], timestamp = Math.floor(Date.now() / 1000);
  const fd = new URLSearchParams({ public_id: publicId, timestamp: String(timestamp), api_key: acc.apiKey, invalidate: "true", signature: sign({ public_id: publicId, timestamp, invalidate: "true" }, acc.apiSecret) });
  const r = await fetch(`https://api.cloudinary.com/v1_1/${m[1]}/${resourceType}/destroy`, { method: "POST", body: fd });
  const j = await r.json().catch(() => ({}));
  return r.ok && ["ok", "not found"].includes(j.result);
}

export async function cleanupExpiredStatuses() {
  const app = adminApp();
  const db = getDatabase(app);
  const accounts = await cloudAccounts(app).catch(() => []);
  const [statusSnapshot, announcementSnapshot] = await Promise.all([
    db.ref(`${DB_ROOT}/statuses`).get(),
    db.ref(`${DB_ROOT}/memberAnnouncements`).get()
  ]);
  const all = statusSnapshot.val() || {};
  const announcements = announcementSnapshot.val() || {};
  const now = Date.now();
  const retention = await readRetention(db, DB_ROOT);
  const statusTtl = retentionMs(retention, "status"), proTtl = retentionMs(retention, "pro");
  let removed = 0, mediaDeleted = 0, failed = 0, announcementsRemoved = 0;
  for (const [owner, map] of Object.entries(all)) {
    for (const [id, s] of Object.entries(map || {})) {
      if (!s || typeof s !== "object") continue;
      const exp = Number(s.expiresAt) || (Number(s.createdAt) || 0) + statusTtl;
      if (exp > now) continue;
      if (s.mediaUrl) {
        const ok = await destroyCloudMedia(s.mediaUrl, accounts).catch(() => false);
        if (ok) mediaDeleted++;
        else if (now - exp < GIVE_UP_AFTER_MS) { failed++; continue; }
      }
      await db.ref(`${DB_ROOT}/statuses/${owner}/${id}`).remove();
      removed++;
    }
  }
  // Les publications « Statut Pro » vivent dans memberAnnouncements, pas dans statuses.
  // Elles doivent aussi être nettoyées après 24 h, sans toucher aux annonces classiques.
  for (const [id, item] of Object.entries(announcements)) {
    if (!item || item.kind !== "pro_status") continue;
    // Le Statut Pro est écrit par l'application : sa durée est plafonnée ici à celle choisie par le Fondateur.
    const latest = (Number(item.createdAt) || 0) + proTtl;
    const expiresAt = Math.min(Number(item.expiresAt) || latest, latest);
    if (expiresAt > now) continue;
    if (item.mediaUrl) await destroyCloudMedia(item.mediaUrl, accounts).catch(() => false);
    await db.ref(`${DB_ROOT}/memberAnnouncements/${id}`).remove();
    announcementsRemoved++;
  }
  return { removed, mediaDeleted, failed, announcementsRemoved };
}
