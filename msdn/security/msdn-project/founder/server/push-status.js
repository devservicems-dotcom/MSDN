// État des notifications Web Push : réservé au fondateur principal.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { isPushConfigurationReady } from "./_push-readiness.js";

const ROOT = "msdn/v3";
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error("Firebase non configuré");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL: databaseURL.trim() });
}

export default async function handler(req) {
  if (req.method !== "GET") return json({ message: "Méthode non autorisée." }, 405);
  try {
    const app = adminApp();
    const authorization = req.headers.get("authorization") || "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    if (!token) return json({ message: "Authentification requise." }, 401);

    const user = await getAuth(app).verifyIdToken(token, true);
    const owner = (process.env.ADMIN_UID || process.env.FOUNDER_OWNER_UID || process.env.FOUNDER_UID || "").trim();
    if (!owner || user.uid !== owner) return json({ message: "Réservé au fondateur principal." }, 403);

    const db = getDatabase(app);
    const [memberSnapshot, shopSnapshot, deliverySnapshot] = await Promise.all([
      db.ref(`${ROOT}/pushSubscriptions`).get(),
      db.ref(`${ROOT}/shop/pushSubscriptions`).get(),
      db.ref(`${ROOT}/delivery/pushSubscriptions`).get(),
    ]);
    const countSubscriptions = snapshot => {
      let subscribers = 0, devices = 0;
      for (const entries of Object.values(snapshot.val() || {})) {
        const count = entries && typeof entries === "object" ? Object.keys(entries).length : 0;
        if (count > 0) { subscribers++; devices += count; }
      }
      return { subscribers, devices };
    };
    const members = countSubscriptions(memberSnapshot);
    const shop = countSubscriptions(shopSnapshot);
    const delivery = countSubscriptions(deliverySnapshot);
    const subscribers = members.subscribers;
    const devices = members.devices;

    const publicKey = (process.env.VAPID_PUBLIC_KEY || "").trim();
    const privateKey = (process.env.VAPID_PRIVATE_KEY || "").trim();
    const subject = (process.env.VAPID_SUBJECT || "").trim();
    const memberURL = (process.env.MSDN_MEMBER_URL || "https://msdn-membres.msdigitalnetwork.workers.dev").trim();
    const shopURL = (process.env.MSDN_SHOP_URL || "https://msdigitalnetwork.site/shop/").trim();
    const deliveryURL = (process.env.MSDN_DELIVERY_URL || "https://msdigitalnetwork.site").trim();
    const subjectValid = subject.startsWith("mailto:")
      ? /^[^\s@]+@[^\s@]+$/.test(subject.slice(7))
      : (() => { try { return new URL(subject).protocol === "https:"; } catch { return false; } })();
    const vapidConfigured = /^[A-Za-z0-9_-]{80,100}$/.test(publicKey)
      && /^[A-Za-z0-9_-]{40,50}$/.test(privateKey) && subjectValid;
    let memberUrlConfigured = false;
    try {
      const parsed = new URL(memberURL);
      memberUrlConfigured = parsed.protocol === "https:" && !parsed.username && !parsed.password;
    } catch {}
    let shopUrlConfigured = false;
    try {
      const parsed = new URL(shopURL);
      shopUrlConfigured = parsed.protocol === "https:" && !parsed.username && !parsed.password;
    } catch {}
    let deliveryUrlConfigured = false;
    try { const parsed = new URL(deliveryURL); deliveryUrlConfigured = parsed.protocol === "https:" && !parsed.username && !parsed.password; } catch {}

    let keyFingerprint = "", memberKeyFingerprint = "", sameKeys = null;
    let subjectFingerprint = "", memberSubjectFingerprint = "", sameSubject = null;
    let memberKeyPairMatches = null, memberSubjectConfigured = null;
    let shopKeyFingerprint = "", sameShopKeys = null;
    let deliveryKeyFingerprint = "", sameDeliveryKeys = null;
    try {
      const { vapidFingerprint, vapidSubjectFingerprint } = await import("./_webpush.js");
      keyFingerprint = await vapidFingerprint(publicKey);
      if (subjectValid) subjectFingerprint = await vapidSubjectFingerprint(subject);
    } catch {}
    if (memberUrlConfigured && keyFingerprint) {
      try {
        const memberOrigin = new URL(memberURL).origin;
        const r = await fetch(memberOrigin + "/fn/push-config", { headers: { accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(5000) });
        const d = await r.json().catch(() => ({}));
        if (r.ok && d && d.publicKey) {
          const { vapidFingerprint } = await import("./_webpush.js");
          memberKeyFingerprint = d.keyFingerprint || (await vapidFingerprint(d.publicKey));
          sameKeys = memberKeyFingerprint === keyFingerprint;
          memberKeyPairMatches = d.keyPairMatches === true;
          memberSubjectConfigured = d.subjectConfigured === true;
          memberSubjectFingerprint = String(d.subjectFingerprint || "");
          sameSubject = Boolean(subjectFingerprint && memberSubjectFingerprint && memberSubjectFingerprint === subjectFingerprint);
        }
      } catch { sameKeys = null; }
    }
    if (shopUrlConfigured && keyFingerprint) {
      try {
        const shopOrigin = new URL(shopURL).origin;
        const r = await fetch(shopOrigin + "/shop/api/public/shop-push", { headers: { accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(5000) });
        const d = await r.json().catch(() => ({}));
        if (r.ok && d && d.publicKey) {
          const { vapidFingerprint } = await import("./_webpush.js");
          shopKeyFingerprint = d.keyFingerprint || (await vapidFingerprint(d.publicKey));
          sameShopKeys = shopKeyFingerprint === keyFingerprint;
        }
      } catch { sameShopKeys = null; }
    }
    if (deliveryUrlConfigured && keyFingerprint) {
      try {
        const deliveryOrigin = new URL(deliveryURL).origin;
        const r = await fetch(deliveryOrigin + "/fn/delivery/push-config", { headers: { accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(5000) });
        const d = await r.json().catch(() => ({}));
        if (r.ok && d && d.publicKey) { const { vapidFingerprint } = await import("./_webpush.js"); deliveryKeyFingerprint = d.keyFingerprint || (await vapidFingerprint(d.publicKey)); sameDeliveryKeys = deliveryKeyFingerprint === keyFingerprint; }
      } catch { sameDeliveryKeys = null; }
    }
    let keyPairMatches = false;
    if (vapidConfigured) {
      const { vapidKeysMatch } = await import("./_webpush.js");
      keyPairMatches = await vapidKeysMatch(publicKey, privateKey);
    }
    // Ne jamais annoncer « prêt » si la configuration du Worker Membres est injoignable ou non vérifiée.
    const ready = isPushConfigurationReady({ vapidConfigured, keyPairMatches, memberUrlConfigured,
      sameKeys, memberKeyPairMatches, memberSubjectConfigured, sameSubject, sameShopKeys, sameDeliveryKeys });
    return json({ ok: true, subscribers, devices, shopSubscribers: shop.subscribers, shopDevices: shop.devices, deliverySubscribers: delivery.subscribers, deliveryDevices: delivery.devices, vapidConfigured, keyPairMatches, memberUrlConfigured, shopUrlConfigured, deliveryUrlConfigured,
      memberKeyPairMatches, memberSubjectConfigured, ready, keyFingerprint, memberKeyFingerprint, sameKeys,
      subjectFingerprint, memberSubjectFingerprint, sameSubject, shopKeyFingerprint, sameShopKeys, deliveryKeyFingerprint, sameDeliveryKeys });
  } catch {
    return json({ message: "État des notifications indisponible." }, 500);
  }
}
