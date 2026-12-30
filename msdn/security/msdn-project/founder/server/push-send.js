// Envoi des notifications Web Push. Réservé au fondateur principal.
// Les clés VAPID restent dans les variables d’environnement côté serveur (jamais dans le navigateur).
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
const DB_ROOT = "msdn/v3";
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
    if (!bearer) return json({ message: "Authentification requise." }, 401);
    const user = await getAuth(app).verifyIdToken(bearer, true);
    const adminUid = (process.env.ADMIN_UID || process.env.FOUNDER_OWNER_UID || process.env.FOUNDER_UID || "").trim();
    if (!adminUid || user.uid !== adminUid) return json({ message: "Action réservée au fondateur principal." }, 403);

    const publicKey = (process.env.VAPID_PUBLIC_KEY || "").trim(), privateKey = (process.env.VAPID_PRIVATE_KEY || "").trim();
    const subject = (process.env.VAPID_SUBJECT || "").trim();
    if (!/^[A-Za-z0-9_-]{80,100}$/.test(publicKey) || !/^[A-Za-z0-9_-]{40,50}$/.test(privateKey) || !/^(mailto:[^\s@]+@[^\s@]+|https:\/\/[^\s]+)$/.test(subject)) return json({ code: "PUSH_NON_CONFIGURE", message: "Les notifications ne sont pas encore configurées sur le service sélectionné. Contacte le Fondateur ou l’équipe technique." }, 503);

    const { sendWebPush, vapidFingerprint, pushErrorHint, vapidKeysMatch } = await import("./_webpush.js");
    if (!(await vapidKeysMatch(publicKey, privateKey))) return json({ code: "PUSH_KEY_PAIR_INVALID", message: "Le service de notifications doit être vérifié avant l’envoi. Réactive les alertes sur les appareils après correction." }, 503);
    const currentFp = await vapidFingerprint(publicKey);
    const vapid = { subject, publicKey, privateKey };

    const body = await req.json().catch(() => ({}));
    const db = getDatabase(app);
    const platform = ['members', 'shop', 'delivery'].includes(body.platform) ? body.platform : (!body.platform ? 'members' : '');
    if (!platform) return json({ message: 'Choisis une application destinataire valide.' }, 422);
    const appRoot = platform === 'shop' ? `${DB_ROOT}/shop` : platform === 'delivery' ? `${DB_ROOT}/delivery` : DB_ROOT;
    const subscriptionsPath = `${appRoot}/pushSubscriptions`;
    const announcementsPath = `${appRoot}/publicAnnouncements`;
    const notificationsPath = `${appRoot}/notifications`;
    if (body.test === true && (String(body.uid || '') !== user.uid || (Array.isArray(body.uids) && body.uids.length > 0))) {
      return json({ message: 'Une notification test peut être envoyée uniquement aux appareils de ton propre compte.' }, 403);
    }
    const singleUid = typeof body.uid === 'string' ? [body.uid] : [];
    const isBroadcast = !singleUid.length && !(Array.isArray(body.uids) && body.uids.length);
    let uids = [...new Set((Array.isArray(body.uids) ? body.uids : singleUid).map(String).filter(x => /^[A-Za-z0-9_-]{5,128}$/.test(x)))].slice(0, 500);
    if (body.audience === 'subscribers' && !uids.length) {
      const subSnap = await db.ref(subscriptionsPath).limitToFirst(500).get();
      uids = Object.keys(subSnap.val() || {}).filter(x => /^[A-Za-z0-9_-]{5,128}$/.test(x)).slice(0, 500);
    }
    const title = String(body.title || 'MS Digital Network').trim().slice(0, 120);
    const text = String(body.body || body.message || '').trim().slice(0, 240);
    const memberBaseRaw = platform === 'shop'
      ? (process.env.MSDN_SHOP_URL || 'https://msdigitalnetwork.site/shop/').trim()
      : platform === 'delivery'
        ? (process.env.MSDN_DELIVERY_URL || 'https://msdigitalnetwork.site').trim()
        : (process.env.MSDN_MEMBER_URL || 'https://msdn-membres.msdigitalnetwork.workers.dev').trim();
    let memberBase;
    try {
      memberBase = new URL(memberBaseRaw);
      if (memberBase.protocol !== 'https:' || memberBase.username || memberBase.password) throw new Error('URL invalide');
    } catch {
      return json({ code: 'APP_URL_INVALID', message: 'L’adresse de l’application destinataire n’est pas configurée correctement.' }, 503);
    }
    const defaultPath = platform === 'shop' ? '/shop/?vue=notifications' : platform === 'delivery' ? '/livreur/' : '/utilisateur/?msdn_page=Notifications';
    const candidateUrl = typeof body.url === 'string' && body.url.trim() ? body.url.trim() : defaultPath;
    let safeTarget;
    try {
      safeTarget = candidateUrl.startsWith('/') && !candidateUrl.startsWith('//') && !candidateUrl.includes('\\')
        ? new URL(candidateUrl, memberBase.origin)
        : new URL(candidateUrl);
    } catch { return json({ message: 'Lien de notification invalide.' }, 422); }
    const targetPath = safeTarget.pathname;
    const pathAllowed = platform === 'members'
      ? targetPath.startsWith('/utilisateur/')
      : platform === 'shop'
        ? targetPath.startsWith('/shop/')
        : targetPath.startsWith('/livreur/');
    if (safeTarget.protocol !== 'https:' || safeTarget.origin !== memberBase.origin || safeTarget.username || safeTarget.password || !pathAllowed) {
      return json({ message: 'Choisis un lien qui appartient à l’application destinataire.' }, 422);
    }
    const url = safeTarget.href;
    if (!uids.length && (!isBroadcast || body.test === true)) return json({ message: 'Aucun appareil abonné aux notifications. Pour une annonce visible dans l’application, désactive le test et envoie une diffusion normale.' }, 400);

    let sent = 0, failed = 0, removed = 0;
    const failures = [];
    const failureCounts = {};
    let tagHash = 0; for (const ch of `${title}|${text}|${url}`) tagHash = (Math.imul(31, tagHash) + ch.charCodeAt(0)) | 0;
    const payload = JSON.stringify({ title, body: text, url, tag: 'n' + (tagHash >>> 0).toString(36) });
    for (const uid of uids) {
      const snap = await db.ref(`${subscriptionsPath}/${uid}`).get();
      if (!snap.exists()) continue;
      for (const [id, s] of Object.entries(snap.val() || {})) {
        if (s.vapidKey && currentFp && s.vapidKey !== currentFp) {
          failed++;
          failureCounts['clé'] = (failureCounts['clé'] || 0) + 1;
          let host = '';
          try { host = new URL(s.endpoint).hostname; } catch {}
          failures.push({ uid, deviceId: id, status: 'clé', endpointHost: host, reason: 'Abonnement créé avec une autre clé VAPID : mets les mêmes clés dans les deux Workers, puis demande à l’appareil de réactiver les notifications.' });
          continue;
        }
        try {
          await sendWebPush({ endpoint: s.endpoint, keys: s.keys }, payload, { ttl: 3600, vapid });
          sent++;
        } catch (e) {
          if (e?.statusCode === 404 || e?.statusCode === 410) { await db.ref(`${subscriptionsPath}/${uid}/${id}`).remove(); removed++; }
          else {
            failed++;
            const status = Number(e?.statusCode || 0) || 'network';
            failureCounts[status] = (failureCounts[status] || 0) + 1;
            let endpointHost = '';
            try { endpointHost = new URL(s.endpoint).hostname; } catch {}
            const detail = [e?.hint, String(e?.body || e?.message || 'Erreur Push')].filter(Boolean).join(' — ');
            const safeDetail = /(VAPID_|FIREBASE_|MSDN_[A-Z_]+|process\.env|applicationServerKey)/i.test(detail) ? 'Le service de notifications doit être vérifié.' : detail.replace(/[A-Z0-9_]{5,}/g, 'information technique').slice(0,180);
            failures.push({ uid, deviceId:id, status, endpointHost, reason: safeDetail || 'Le service de notifications a refusé cet appareil.' });
          }
        }
      }
    }
    // Les notifications sont enregistrées uniquement dans le flux de l’application sélectionnée.
    if (uids.length && body.test !== true) {
      const now = Date.now(), updates = {};
      for (const uid of uids) {
        const noticeRef = db.ref(`${notificationsPath}/${uid}`).push();
        updates[`${notificationsPath}/${uid}/${noticeRef.key}`] = { id: noticeRef.key, title, message: text, url, platform, kind: 'founder_push', createdAt: now, read: false };
      }
      if (Object.keys(updates).length) await db.ref().update(updates);
    }
    if (isBroadcast && body.test !== true) {
      await db.ref(announcementsPath).push({ title, message: text, url, platform, kind: 'Notification', audience: 'all', active: true, source: 'founder-push', createdAt: Date.now(), sentBy: user.uid, sent, failed });
    }
    return json({ ok: true, platform, sent, failed, removed, failureCounts, failures: failures.slice(0, 30), message: failed ? 'Certains services Push ont refusé la livraison. Consulte les détails des erreurs.' : `Envoi accepté pour la plateforme ${platform}.` });
  } catch (e) {
    return json({ code:'PUSH_SERVER_ERROR', message: 'Envoi des notifications impossible pour le moment. Vérifie la configuration du service sélectionné.' }, 500);
  }
}
