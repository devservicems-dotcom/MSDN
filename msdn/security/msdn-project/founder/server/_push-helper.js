// Envoi Web Push vers les abonnés d'un membre (alertes de l'application).
// Variables : VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY (secret), VAPID_SUBJECT (mailto:…). Sans elles, rien n'est envoyé.
import { sendWebPush, vapidFingerprint } from "./_webpush.js";
const SUB_ROOT = "msdn/v3/pushSubscriptions";
export async function pushToUid(db, uid, payload) {
  const publicKey = (process.env.VAPID_PUBLIC_KEY || "").trim();
  const privateKey = (process.env.VAPID_PRIVATE_KEY || "").trim();
  const subject = (process.env.VAPID_SUBJECT || "").trim();
  if (!publicKey || !privateKey || !subject || !/^[A-Za-z0-9_-]{5,128}$/.test(String(uid || ""))) return { sent: 0, skipped: true };
  const vapid = { subject, publicKey, privateKey };
  const currentFp = await vapidFingerprint(publicKey);
  const snap = await db.ref(`${SUB_ROOT}/${uid}`).get();
  let tagHash = 0; const seed = `${payload?.title || ''}|${payload?.body || ''}|${payload?.url || ''}`; for (const ch of seed) tagHash = (Math.imul(31, tagHash) + ch.charCodeAt(0)) | 0;
  const body = JSON.stringify({ ...payload, tag: payload?.tag || ('n' + (tagHash >>> 0).toString(36)) });
  let sent = 0, mismatched = 0, failed = 0;
  for (const [id, s] of Object.entries(snap.val() || {})) {
    if (s.vapidKey && currentFp && s.vapidKey !== currentFp) { mismatched++; continue; }
    try {
      await sendWebPush({ endpoint: s.endpoint, keys: s.keys }, body, { ttl: 3600, vapid });
      sent++;
    } catch (e) {
      if (e?.statusCode === 404 || e?.statusCode === 410) await db.ref(`${SUB_ROOT}/${uid}/${id}`).remove().catch(() => {});
      else failed++;
    }
  }
  return { sent, mismatched, failed };
}
