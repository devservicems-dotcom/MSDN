// Notifications programmées, isolées par application. Exécution toutes les cinq minutes par Cron.
import { getDb, json, methodGuard, readBody, requireAccess, appendAudit, cleanText } from "./founder/_shared.mjs";
import { generateGeminiText } from "../../member/server/_gemini.js";
import { sendWebPush, vapidFingerprint, vapidKeysMatch } from "./_webpush.js";

const ROOT = "msdn/v3";
const APP = {
  members: { subscriptions: `${ROOT}/pushSubscriptions`, notifications: `${ROOT}/notifications`, announcements: `${ROOT}/publicAnnouncements`, base: () => String(process.env.MSDN_MEMBER_URL || "https://msdn-membres.msdigitalnetwork.workers.dev").trim(), fallback: "/utilisateur/?msdn_page=Notifications" },
  shop: { subscriptions: `${ROOT}/shop/pushSubscriptions`, notifications: `${ROOT}/shop/notifications`, announcements: `${ROOT}/shop/publicAnnouncements`, base: () => String(process.env.MSDN_SHOP_URL || "https://msdigitalnetwork.site/shop/").trim(), fallback: "/shop/?vue=notifications" },
  delivery: { subscriptions: `${ROOT}/delivery/pushSubscriptions`, notifications: `${ROOT}/delivery/notifications`, announcements: `${ROOT}/delivery/publicAnnouncements`, base: () => String(process.env.MSDN_DELIVERY_URL || "https://msdigitalnetwork.site").trim(), fallback: "/livreur/" }
};
const validUid = value => /^[A-Za-z0-9_-]{5,128}$/.test(String(value || ""));
function safePath(value, fallback) {
  const path = cleanText(value, 500) || fallback;
  return path.startsWith("/") && !path.startsWith("//") && !path.includes("\\") && !/[\u0000-\u001f]/.test(path) ? path : fallback;
}
function ownerOnly(access) { return access?.status === "active" && access?.role === "owner"; }

export default async function handler(req) {
  const guard = methodGuard(req, ["GET", "POST"]);
  if (guard) return guard;
  try {
    const { user, access } = await requireAccess(req, "msdn.notifications.read");
    if (!ownerOnly(access)) return json({ ok: false, message: "Cette action est réservée au Fondateur principal." }, 403, req);
    const db = getDb();
    if (req.method === "GET") {
      const snap = await db.ref(`${ROOT}/scheduledNotifications`).limitToLast(150).get();
      const items = Object.entries(snap.val() || {}).map(([id, row]) => ({ id, ...row })).sort((a,b) => Number(a.runAt||0)-Number(b.runAt||0));
      return json({ ok: true, items }, 200, req);
    }
    const body = await readBody(req);
    if (body.action === "draft") {
      const topic = cleanText(body.topic, 500);
      if (topic.length < 3) return json({ ok: false, message: "Décris brièvement le sujet de la notification." }, 422, req);
      const platform = String(body.platform || "members");
      if (!APP[platform]) return json({ ok: false, message: "Choisis une application destinataire valide avant de rédiger." }, 422, req);
      const model = String(process.env.GEMINI_MODEL || "gemini-flash-latest").trim();
      const prompt = `Rédige une notification destinée à l’application ${platform}. Sujet : ${topic}. Retourne uniquement un objet JSON avec deux propriétés textuelles : title et message. title : 3 à 7 mots, maximum 120 caractères. message : clair, professionnel, maximum 200 caractères. N’ajoute ni balise Markdown, ni commentaire, ni promesse non vérifiée.`;
      let result = await generateGeminiText({
        model,
        systemInstruction: "Tu es le rédacteur officiel de MS DIGITAL NETWORK. Tes textes sont courts, exacts, naturels et en français. Respecte strictement le format demandé.",
        contents: [{ role: "user", content: prompt }],
        temperature: 0.35, maxOutputTokens: 260, signal: AbortSignal.timeout(35000)
      });
      // Certains projets utilisent encore un identifiant de modèle Gemini devenu indisponible.
      // On essaie un modèle de repli seulement en cas d’erreur de modèle, sans masquer les erreurs d’authentification/quota.
      if (!result.ok && [400, 404].includes(Number(result.status)) && model !== "gemini-2.5-flash") {
        result = await generateGeminiText({
          model: "gemini-2.5-flash",
          systemInstruction: "Tu es le rédacteur officiel de MS DIGITAL NETWORK. Retourne uniquement un objet JSON title/message en français.",
          contents: [{ role: "user", content: prompt }], temperature: 0.35, maxOutputTokens: 260, signal: AbortSignal.timeout(35000)
        });
      }
      if (!result.ok) {
        const missing = Number(result.status) === 503 && /Configure GEMINI|Aucune clé|GROQ_API_KEY/i.test(String(result.error || ""));
        return json({ ok: false, message: missing
          ? "Aucun fournisseur IA n’est configuré dans les secrets du Worker Fondateur. Ajoute GEMINI_API_KEY ou GROQ_API_KEY, puis redéploie."
          : `L’assistant IA n’a pas pu rédiger la notification (service ${Number(result.status) || "indisponible"}). Vérifie la clé et le modèle IA configurés dans Fondateur.` }, 503, req);
      }
      let draft = null;
      const rawText = String(result.text || "").replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
      try { draft = JSON.parse(rawText); } catch {
        const first = rawText.indexOf("{"); const last = rawText.lastIndexOf("}");
        if (first >= 0 && last > first) { try { draft = JSON.parse(rawText.slice(first, last + 1)); } catch {} }
      }
      if (!draft || typeof draft !== "object") {
        const titleLine = rawText.match(/(?:titre|title)\s*[:：-]\s*([^\n]+)/i);
        const messageLine = rawText.match(/(?:message|texte)\s*[:：-]\s*([\s\S]+)/i);
        if (titleLine && messageLine) draft = { title: titleLine[1], message: messageLine[1] };
      }
      const title = cleanText(draft?.title, 120), message = cleanText(draft?.message, 240);
      if (title.length < 2 || message.length < 2) return json({ ok: false, message: "La réponse IA reçue n’est pas exploitable. Réessaie ou complète le titre et le message manuellement." }, 502, req);
      return json({ ok: true, title, message, provider: String(result.provider || "IA") }, 200, req);
    }
    if (body.action === "cancel") {
      const id = cleanText(body.id, 128);
      if (!/^[A-Za-z0-9_-]{5,128}$/.test(id)) return json({ ok: false, message: "Notification programmée introuvable." }, 422, req);
      const ref = db.ref(`${ROOT}/scheduledNotifications/${id}`);
      const snap = await ref.get();
      if (!snap.exists() || snap.val()?.status !== "pending") return json({ ok: false, message: "Cette notification est déjà envoyée ou indisponible." }, 409, req);
      await ref.update({ status: "cancelled", cancelledAt: Date.now(), cancelledBy: user.uid });
      await appendAudit({ uid: user.uid, action: "msdn.notification.schedule.cancel", targetType: "scheduled_notification", targetId: id });
      return json({ ok: true, message: "Programmation annulée." }, 200, req);
    }
    if (body.action !== "schedule") return json({ ok: false, message: "Action non reconnue." }, 422, req);
    const platform = String(body.platform || "members");
    if (!APP[platform]) return json({ ok: false, message: "Choisis l’application destinataire." }, 422, req);
    const title = cleanText(body.title, 120), message = cleanText(body.message, 240);
    if (title.length < 2 || message.length < 2) return json({ ok: false, message: "Ajoute un titre et un message avant de programmer." }, 422, req);
    const dates = Array.isArray(body.runAt) ? [...new Set(body.runAt.map(Number).filter(Number.isFinite))] : [];
    if (!dates.length || dates.length > 10) return json({ ok: false, message: "Choisis entre une et dix dates de diffusion." }, 422, req);
    const now = Date.now();
    if (dates.some(value => value < now + 60_000 || value > now + 365 * 24 * 60 * 60 * 1000)) return json({ ok: false, message: "Chaque date doit être au moins une minute dans le futur et dans les douze prochains mois." }, 422, req);
    const app = APP[platform], baseRaw = app.base();
    let origin;
    try { const base = new URL(baseRaw); if (base.protocol !== "https:" || base.username || base.password) throw new Error(); origin = base.origin; }
    catch { return json({ ok: false, message: "L’adresse de cette application n’est pas encore configurée." }, 503, req); }
    const path = safePath(body.url, app.fallback);
    const pathAllowed = platform === 'members' ? path.startsWith('/utilisateur/') : platform === 'shop' ? path.startsWith('/shop/') : path.startsWith('/livreur/');
    if (!pathAllowed) return json({ ok: false, message: "Choisis une page appartenant à l’application sélectionnée." }, 422, req);
    const url = new URL(path, origin).href;
    const created = [];
    for (const runAt of dates.sort((a,b)=>a-b)) {
      const ref = db.ref(`${ROOT}/scheduledNotifications`).push();
      await ref.set({ platform, title, message, url, runAt, status: "pending", createdAt: now, createdBy: user.uid });
      created.push({ id: ref.key, platform, title, message, url, runAt, status: "pending" });
    }
    await appendAudit({ uid: user.uid, action: "msdn.notification.schedule.create", targetType: "scheduled_notification", targetId: created.map(x=>x.id).join(","), details: { platform, count: created.length } });
    return json({ ok: true, created, message: `${created.length} notification(s) programmée(s).` }, 200, req);
  } catch (error) {
    return json({ ok: false, message: String(error?.message || "Service de programmation indisponible.").slice(0, 220) }, Number(error?.statusCode) || 500, req);
  }
}

// options.db / options.sendWebPush / options.vapidKeysMatch : injection réservée aux tests automatisés.
export async function runDueScheduledNotifications(options = {}) {
  const db = options.db || getDb();
  const pushSender = options.sendWebPush || sendWebPush;
  const keysMatch = options.vapidKeysMatch || vapidKeysMatch;
  const fingerprintOf = options.vapidFingerprint || vapidFingerprint;
  const now = Date.now();
  let rows;
  try {
    const snap = await db.ref(`${ROOT}/scheduledNotifications`).orderByChild("status").equalTo("pending").limitToFirst(200).get();
    rows = snap.val() || {};
  } catch {
    // Secours si l’index Firebase « status » n’est pas encore publié : lecture bornée sans tri serveur,
    // pour que les programmations partent quand même au lieu de rester bloquées en attente.
    const snap = await db.ref(`${ROOT}/scheduledNotifications`).limitToLast(300).get();
    rows = Object.fromEntries(Object.entries(snap.val() || {}).filter(([, row]) => row?.status === "pending"));
  }
  const due = Object.entries(rows).filter(([, row]) => Number(row?.runAt) <= now).slice(0, 40);
  let sent = 0, failed = 0, skipped = 0, recovered = 0;
  // Une diffusion interrompue (Worker arrêté en cours d’envoi) ne doit pas rester « en cours » indéfiniment.
  // Elle est marquée en échec, jamais renvoyée automatiquement, pour éviter tout envoi en double.
  try {
    const stuck = await db.ref(`${ROOT}/scheduledNotifications`).limitToLast(300).get();
    for (const [id, row] of Object.entries(stuck.val() || {})) {
      if (row?.status !== "sending" || Number(row.startedAt || 0) > now - 15 * 60 * 1000) continue;
      const done = await db.ref(`${ROOT}/scheduledNotifications/${id}`).transaction(current => current && current.status === "sending" && Number(current.startedAt || 0) <= now - 15 * 60 * 1000 ? { ...current, status: "failed", failedAt: now, failure: "Diffusion interrompue avant la fin. Vérifie puis reprogramme si nécessaire." } : undefined).catch(() => null);
      if (done?.committed) recovered++;
    }
  } catch { /* contrôle de reprise facultatif */ }
  for (const [id, row] of due) {
    const ref = db.ref(`${ROOT}/scheduledNotifications/${id}`);
    const claim = await ref.transaction(current => current && current.status === "pending" && Number(current.runAt) <= now ? { ...current, status: "sending", startedAt: now } : undefined).catch(() => null);
    if (!claim?.committed) { skipped++; continue; }
    try {
      const platform = String(row.platform || ""), app = APP[platform];
      if (!app) throw new Error("Destination invalide.");
      const publicKey = String(process.env.VAPID_PUBLIC_KEY || "").trim(), privateKey = String(process.env.VAPID_PRIVATE_KEY || "").trim(), subject = String(process.env.VAPID_SUBJECT || "").trim();
      if (!publicKey || !privateKey || !subject || !(await keysMatch(publicKey, privateKey))) throw new Error("Le service de notifications doit être configuré avant la diffusion.");
      const fingerprint = await fingerprintOf(publicKey);
      const subSnap = await db.ref(app.subscriptions).limitToFirst(1000).get();
      const allSubscriptions = subSnap.val() || {};
      // Le lien est enregistré en adresse complète : on le ramène à un chemin interne de la même application,
      // sinon le lien choisi par le Fondateur serait toujours remplacé par la page par défaut.
      let storedPath = String(row.url || "");
      try { const origin = new URL(app.base()).origin; const parsed = new URL(storedPath, origin); if (parsed.origin === origin) storedPath = parsed.pathname + parsed.search + parsed.hash; } catch { /* lien invalide : page par défaut */ }
      const url = safePath(storedPath, app.fallback);
      const pathAllowed = platform === 'members' ? url.startsWith('/utilisateur/') : platform === 'shop' ? url.startsWith('/shop/') : url.startsWith('/livreur/');
      if (!pathAllowed) throw new Error("Lien interne incompatible avec l’application.");
      const base = new URL(app.base());
      if (base.protocol !== 'https:') throw new Error("Adresse de l’application invalide.");
      const target = new URL(url, base.origin).href;
      const title = cleanText(row.title, 120) || "MS Digital Network", message = cleanText(row.message, 240);
      const tag = `scheduled-${id}`;
      const payload = JSON.stringify({ title, body: message, url: target, tag });
      const updates = {}, announcement = db.ref(app.announcements).push();
      let recipients = 0, pushed = 0, pushFailed = 0;
      for (const [uid, devices] of Object.entries(allSubscriptions)) {
        if (!validUid(uid)) continue;
        const notice = db.ref(`${app.notifications}/${uid}`).push();
        updates[`${app.notifications}/${uid}/${notice.key}`] = { id: notice.key, title, message, url: target, platform, kind: "scheduled_notification", createdAt: now, read: false };
        recipients++;
        for (const [deviceId, subscription] of Object.entries(devices || {})) {
          if (!subscription?.endpoint || !subscription?.keys?.p256dh || !subscription?.keys?.auth) continue;
          if (subscription.vapidKey && subscription.vapidKey !== fingerprint) continue;
          try { await pushSender({ endpoint: subscription.endpoint, keys: subscription.keys }, payload, { ttl: 3600, vapid: { publicKey, privateKey, subject } }); pushed++; }
          catch (error) { pushFailed++; if (error?.statusCode === 404 || error?.statusCode === 410) await db.ref(`${app.subscriptions}/${uid}/${deviceId}`).remove().catch(()=>{}); }
        }
      }
      if (Object.keys(updates).length) await db.ref().update(updates);
      await announcement.set({ title, message, url: target, platform, kind: "Notification", audience: "all", active: true, source: "founder-scheduler", createdAt: now, scheduledId: id });
      // Trace d’exécution réelle : nombre de comptes notifiés et d’appareils effectivement joints.
      await ref.update({ status: "sent", sentAt: Date.now(), result: `Diffusion enregistrée : ${recipients} compte(s), ${pushed} appareil(s) joint(s)${pushFailed ? `, ${pushFailed} envoi(s) non abouti(s)` : ""}.`, stats: { recipients, pushed, pushFailed } });
      sent++;
    } catch (error) {
      await ref.update({ status: "failed", failedAt: Date.now(), failure: /(VAPID_|FIREBASE_|MSDN_[A-Z_]+|process\.env)/i.test(String(error?.message || '')) ? "Le service de notifications doit être vérifié." : String(error?.message || "Échec de diffusion.").slice(0, 180) });
      failed++;
    }
  }
  return { checked: due.length, sent, failed, skipped, recovered };
}
