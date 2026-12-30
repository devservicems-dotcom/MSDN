// Notifications exclusives à MSDN DELIVERY. Aucune écriture dans le flux Membres ou Shop.
import { createHash } from "node:crypto";
import { sendWebPush, vapidFingerprint } from "./_webpush.js";
import { enqueueNotificationEmail } from "./_notify.js";

const ROOT = "msdn/v3/delivery";
const validUid = uid => /^[A-Za-z0-9_-]{5,128}$/.test(String(uid || ""));

export async function notifyDelivery(db, uid, { title, message, url = "/livreur/" } = {}) {
  if (!validUid(uid)) return { skipped: true };
  const safeTitle = String(title || "MSDN DELIVERY").slice(0, 120);
  const safeMessage = String(message || "").slice(0, 400);
  const safeUrl = typeof url === "string" && /^\/livreur(?:\/|$)/.test(url) && !url.startsWith("//") && !url.includes("\\")
    ? url.slice(0, 500) : "/livreur/";
  const dedupeKey = createHash("sha256").update(`${safeTitle}\n${safeMessage}\n${safeUrl}`).digest("hex").slice(0, 40);
  const dedupeRef = db.ref(`${ROOT}/notificationDedupe/${uid}/${dedupeKey}`);
  const now = Date.now();
  const tx = await dedupeRef.transaction(current => current && now - Number(current) < 90_000 ? undefined : now).catch(() => null);
  if (tx && !tx.committed) return { deduplicated: true };

  const noticeRef = db.ref(`${ROOT}/notifications/${uid}`).push();
  await noticeRef.set({ id: noticeRef.key, title: safeTitle, message: safeMessage, url: safeUrl, platform: "delivery", createdAt: now, read: false });

  await enqueueNotificationEmail(db, uid, { title: safeTitle, message: safeMessage, url: safeUrl, app: "MSDN Delivery", eventId: String(noticeRef.key || "") }).catch((error) => console.warn("delivery email notification enqueue failed", String(error?.message || "error").slice(0, 100)));

  const publicKey = String(process.env.VAPID_PUBLIC_KEY || "").trim();
  const privateKey = String(process.env.VAPID_PRIVATE_KEY || "").trim();
  const subject = String(process.env.VAPID_SUBJECT || "").trim();
  if (!publicKey || !privateKey || !subject) return { stored: true, pushed: 0 };
  const fp = await vapidFingerprint(publicKey).catch(() => "");
  const subsRef = db.ref(`${ROOT}/pushSubscriptions/${uid}`);
  const snapshot = await subsRef.get().catch(() => null);
  let pushed = 0, removed = 0;
  const payload = JSON.stringify({ title: safeTitle, body: safeMessage.slice(0, 160), url: safeUrl, tag: `delivery-${noticeRef.key}` });
  for (const [id, subscription] of Object.entries(snapshot?.val?.() || {})) {
    if (!subscription?.endpoint || !subscription?.keys?.p256dh || !subscription?.keys?.auth) continue;
    if (subscription.vapidKey && fp && subscription.vapidKey !== fp) continue;
    try {
      await sendWebPush({ endpoint: subscription.endpoint, keys: subscription.keys }, payload, { ttl: 3600, vapid: { publicKey, privateKey, subject } });
      pushed++;
    } catch (error) {
      if (error?.statusCode === 404 || error?.statusCode === 410) {
        await subsRef.child(id).remove().catch(() => {});
        removed++;
      }
    }
  }
  return { stored: true, pushed, removed };
}
