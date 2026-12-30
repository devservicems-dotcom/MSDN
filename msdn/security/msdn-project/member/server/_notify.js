// Notifications centralisées : une écriture dans la liste de l'application concernée + un envoi Web Push si configuré.
// Membres : notifications/<uid>. Fondateur : staffNotifications/<uid>.
import { pushToUid } from "./_push-helper.js";
import { createHash } from "node:crypto";
import { getApps, initializeApp, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { sendWithMemberGmail } from "./_gmail-sender.js";
const FOUNDER_UID = String(process.env.FOUNDER_UID || process.env.ADMIN_UID || "8hq8VLvE3VXVPNANM6kyuWmw4k43").trim();
const DEDUPE_WINDOW_MS = 120000;
const DEDUPE_MAX_KEYS = 20;
const EMAIL_QUEUE_ROOT = "msdn/v3/notificationEmailQueue";
const EMAIL_RATE_ROOT = "msdn/v3/notificationEmailRate";
const EMAIL_MAX_PER_HOUR = 18;
const EMAIL_RETRY_MS = [5 * 60_000, 15 * 60_000, 60 * 60_000, 6 * 60 * 60_000, 24 * 60 * 60_000];

export function memberAdminApp() {
  const existing = getApps();
  if (existing.length) return existing[0];
  const raw = String(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || "").trim();
  const databaseURL = String(process.env.FIREBASE_DATABASE_URL || "").trim();
  if (!raw || !databaseURL) throw new Error("FIREBASE_ADMIN_NOT_CONFIGURED");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL });
}

function safeNotificationPath(url, app) {
  const value = String(url || "");
  const roots = app === "MS CHOP" ? ["/shop/"] : app === "MSDN Delivery" ? ["/livreur/"] : app === "MSDN Fondateur" ? ["/fondateur/"] : ["/utilisateur/", "/shop/", "/livreur/", "/growth/", "/agent-studio/", "/manager/", "/builder/"];
  return value.startsWith("/") && !value.startsWith("//") && !value.includes("\\") && roots.some((root) => value.startsWith(root)) ? value.slice(0, 500) : (roots[0] || "/utilisateur/");
}

// Agent Studio and AI Manager are independent Workers, not /agent-studio or /manager routes
// on the main site. Their email links use their deployed worker origins; push/in-app links
// remain on the authenticated member area (the service worker deliberately restricts origin).
export function notificationEmailUrl(app, url) {
  const safePath = safeNotificationPath(url, app);
  if (app === "MS AGENT STUDIO") return "https://ms-agent-studio.msdigitalnetwork.workers.dev/";
  if (app === "MS AI Manager") return "https://msdn-ai-manager.msdigitalnetwork.workers.dev/";
  if (app === "MSDN Web Builder") return "https://msdigitalnetwork.site/builder/";
  return `https://msdigitalnetwork.site${safePath}`;
}

const escapeEmailHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]));

/** Enqueue only transactional events. Marketing/announcements must use a separate opt-in flow. */
export async function enqueueNotificationEmail(db, uid, { title, message, url, app = "MSDN Membres", eventId = "" } = {}) {
  if (!/^[A-Za-z0-9_-]{5,128}$/.test(String(uid || ""))) return { skipped: true, reason: "invalid_uid" };
  const safeTitle = String(title || "Notification MSDN").trim().slice(0, 120);
  const safeMessage = String(message || "").trim().slice(0, 400);
  if (!safeMessage) return { skipped: true, reason: "empty_message" };
  const safeApp = ["MSDN Membres", "MSDN Fondateur", "MSDN Delivery", "MS CHOP", "MSDN AI Growth", "MS AGENT STUDIO", "MS AI Manager", "MSDN Web Builder"].includes(app) ? app : "MS Digital Network";
  const safeUrl = safeNotificationPath(url, safeApp);
  const now = Date.now();
  const eventBucket = Math.floor(now / 600_000);
  const identity = String(eventId || "").trim();
  const id = createHash("sha256").update(identity
    ? [String(uid), safeApp, "event", identity].join("\n")
    : [String(uid), safeApp, safeTitle, safeMessage, safeUrl, String(eventBucket)].join("\n")
  ).digest("hex").slice(0, 40);
  const ref = db.ref(`${EMAIL_QUEUE_ROOT}/${uid}/${id}`);
  const tx = await ref.transaction((current) => {
    if (current?.status === "sent" || current?.status === "skipped") return;
    if (current?.status === "sending" && now - Number(current.lockAt || 0) < 5 * 60_000) return;
    if (current && Number(current.nextAttemptAt || 0) > now) return;
    return {
      app: safeApp, title: safeTitle, message: safeMessage, url: safeUrl,
      status: "pending", attempts: Number(current?.attempts || 0),
      createdAt: Number(current?.createdAt || now), nextAttemptAt: now,
      eventId: String(eventId || "").slice(0, 120),
    };
  });
  // L'envoi est traité par le Cron (toutes les 5 minutes) : les actions métier
  // ne restent pas bloquées sur une latence Gmail ou un quota du fournisseur.
  return { queued: Boolean(tx.committed), id };
}

async function processNotificationEmailJob(db, uid, id) {
  const ref = db.ref(`${EMAIL_QUEUE_ROOT}/${uid}/${id}`);
  const now = Date.now();
  const claim = await ref.transaction((current) => {
    if (!current || ["sent", "skipped", "failed"].includes(current.status)) return;
    if (current.status === "sending" && now - Number(current.lockAt || 0) < 5 * 60_000) return;
    if (Number(current.nextAttemptAt || 0) > now) return;
    return { ...current, status: "sending", lockAt: now, attempts: Number(current.attempts || 0) };
  });
  if (!claim.committed || !claim.snapshot.exists()) return { skipped: true };
  const job = claim.snapshot.val();
  try {
    const auth = getAuth(memberAdminApp());
    const recipient = await auth.getUser(uid);
    if (!recipient.email || recipient.emailVerified !== true || recipient.disabled === true) {
      await ref.update({ status: "skipped", skippedReason: "email_unverified_or_disabled", completedAt: now, lockAt: null });
      return { skipped: true };
    }
    const pref = (await db.ref(`msdn/v3/notificationPreferences/${uid}`).get().catch(() => null))?.val?.() || {};
    if (pref.transactionalEmail === false || pref.emailNotifications === false) {
      await ref.update({ status: "skipped", skippedReason: "email_disabled_by_member", completedAt: now, lockAt: null });
      return { skipped: true };
    }
    const hour = Math.floor(now / 3_600_000);
    const rateRef = db.ref(`${EMAIL_RATE_ROOT}/${uid}/${hour}`);
    let allowed = false;
    const rate = await rateRef.transaction((current) => {
      const count = Number(current?.count || 0);
      if (count >= EMAIL_MAX_PER_HOUR) return;
      allowed = true;
      return { count: count + 1, updatedAt: now };
    });
    if (!rate.committed || !allowed) {
      const nextHour = (hour + 1) * 3_600_000;
      await ref.update({ status: "pending", nextAttemptAt: nextHour, lockAt: null, lastError: "hourly_rate_limit" });
      return { deferred: true };
    }
    const subject = `[${String(job.app || "MSDN").slice(0, 40)}] ${String(job.title || "Notification").slice(0, 150)}`;
    const link = notificationEmailUrl(job.app, job.url);
    const title = escapeEmailHtml(job.title);
    const message = escapeEmailHtml(job.message).replaceAll("\n", "<br>");
    const app = escapeEmailHtml(job.app || "MS DIGITAL NETWORK");
    const html = `<!doctype html><html lang="fr"><meta charset="utf-8"><body style="margin:0;padding:24px;background:#f1f5fc;font-family:Arial,sans-serif;color:#0b1f44"><main style="max-width:580px;margin:auto;background:#fff;border-radius:16px;padding:26px"><p style="color:#155eef;font-weight:bold">${app}</p><h2>${title}</h2><p style="line-height:1.6">${message}</p><p><a href="${escapeEmailHtml(link)}" style="display:inline-block;background:#155eef;color:#fff;padding:12px 18px;border-radius:9px;text-decoration:none">Ouvrir mon espace</a></p><p style="font-size:12px;color:#64748b">E-mail transactionnel automatique lié à une activité de votre compte MSDN. Les annonces commerciales sont envoyées séparément.</p><p style="font-size:12px;color:#64748b">MS DIGITAL NETWORK · Niger</p></main></body></html>`;
    const text = `${job.app || "MS DIGITAL NETWORK"} — ${job.title}\n\n${job.message}\n\nOuvrir : ${link}\n\nE-mail transactionnel automatique.`;
    const sent = await sendWithMemberGmail({ db, to: recipient.email, subject, html, text, role: "noreply" });
    await ref.update({ status: "sent", sentAt: Date.now(), gmailMessageId: String(sent.id || "").slice(0, 120), lockAt: null, lastError: null });
    return { sent: true };
  } catch (error) {
    const attempts = Number(job.attempts || 0) + 1;
    const delay = EMAIL_RETRY_MS[Math.min(attempts - 1, EMAIL_RETRY_MS.length - 1)];
    await ref.update({
      status: attempts >= 6 ? "failed" : "pending",
      attempts,
      nextAttemptAt: Date.now() + delay,
      ...(attempts >= 6 ? { completedAt: Date.now() } : {}),
      lockAt: null,
      lastError: String(error?.message || "email_send_failed").slice(0, 120),
    }).catch(() => {});
    return { sent: false, retry: attempts < 6 };
  }
}

/** Retries failed transactional emails from every MSDN app. Called by the Member Worker Cron. */
export async function runNotificationEmailQueue(limit = 50) {
  const db = getDatabase(memberAdminApp());
  const snapshot = await db.ref(EMAIL_QUEUE_ROOT).get();
  const root = snapshot.val() || {};
  const now = Date.now();
  const jobs = [];
  for (const [uid, items] of Object.entries(root)) {
    for (const [id, item] of Object.entries(items || {})) {
      if (jobs.length >= limit) break;
      if (item && ["pending", "sending"].includes(item.status) && Number(item.nextAttemptAt || 0) <= now) jobs.push([uid, id]);
    }
    if (jobs.length >= limit) break;
  }
  const results = [];
  // Nettoyage borné des traces terminales anciennes : conserve 30 jours d'historique,
  // puis évite une croissance illimitée de la file Firebase.
  const retentionMs = 30 * 24 * 60 * 60_000;
  let cleaned = 0;
  for (const [uid, items] of Object.entries(root)) {
    for (const [id, item] of Object.entries(items || {})) {
      if (cleaned >= 100) break;
      if (!item || !["sent", "skipped", "failed"].includes(item.status)) continue;
      const terminalAt = Number(item.sentAt || item.completedAt || 0);
      if (terminalAt > 0 && now - terminalAt > retentionMs) {
        await db.ref(`${EMAIL_QUEUE_ROOT}/${uid}/${id}`).remove().catch(() => {});
        cleaned += 1;
      }
    }
    if (cleaned >= 100) break;
  }
  // Nettoie les anciens compteurs horaires sans parcourir/supprimer plus de 100 entrées par Cron.
  const currentHour = Math.floor(now / 3_600_000);
  let rateCleaned = 0;
  for (const [uid, hours] of Object.entries(await db.ref(EMAIL_RATE_ROOT).get().then((s) => s.val() || {}).catch(() => ({})))) {
    for (const hourKey of Object.keys(hours || {})) {
      if (rateCleaned >= 100) break;
      if (/^\d{8,16}$/.test(hourKey) && Number(hourKey) < currentHour - 48) {
        await db.ref(`${EMAIL_RATE_ROOT}/${uid}/${hourKey}`).remove().catch(() => {});
        rateCleaned += 1;
      }
    }
    if (rateCleaned >= 100) break;
  }
  // Limite la concurrence Gmail pour éviter les rafales SMTP/API lors d'une vague d'événements.
  for (let index = 0; index < jobs.length; index += 5) {
    const batch = jobs.slice(index, index + 5);
    const batchResults = await Promise.all(batch.map(([uid, id]) => processNotificationEmailJob(db, uid, id).catch(() => ({ sent: false }))));
    results.push(...batchResults);
  }
  return { checked: results.length, sent: results.filter((r) => r?.sent).length, cleaned, rateCleaned };
}

async function claimNotification(db, scope, uid, title, message, url, eventId = "") {
  const key = createHash("sha256").update([String(title), String(message), String(url), String(eventId || "")].join("\n")).digest("hex").slice(0, 40);
  const now = Date.now();
  try {
    // Un petit index glissant évite les doublons sans créer un nœud Firebase permanent
    // pour chaque notification différente.
    const ref = db.ref(`msdn/v3/notificationDedupe/${scope}/${uid}/recent`);
    const tx = await ref.transaction((current) => {
      const recent = current && typeof current === "object" && !Array.isArray(current) ? { ...current } : {};
      for (const [hash, sentAt] of Object.entries(recent)) {
        if (!Number.isFinite(Number(sentAt)) || now - Number(sentAt) >= DEDUPE_WINDOW_MS) delete recent[hash];
      }
      if (Number(recent[key]) > 0) return;
      recent[key] = now;
      const entries = Object.entries(recent).sort((a, b) => Number(a[1]) - Number(b[1]));
      while (entries.length > DEDUPE_MAX_KEYS) {
        const [oldest] = entries.shift();
        delete recent[oldest];
      }
      return recent;
    });
    return !!tx.committed;
  } catch (error) {
    // Ne bloque pas une alerte importante si le stockage de déduplication est indisponible.
    console.warn("notification dedupe unavailable", String(error?.code || error?.message || "error").slice(0, 80));
    return true;
  }
}

export async function notifyMember(db, uid, { title, message, url = "/utilisateur/", app = "MSDN Membres", eventId = "", email = true }) {
  if (!uid) return;
  title = String(title).slice(0, 120);
  message = String(message).slice(0, 400);
  const safeUrl = safeNotificationPath(url, app);
  const scope = String(app).toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40) || "member";
  if (!await claimNotification(db, scope, uid, title, message, safeUrl, eventId)) return { deduplicated: true };
  const createdAt = Date.now();
  await db.ref(`msdn/v3/notifications/${uid}`).push({ title, message, createdAt, read: false }).catch(() => {});
  await pushToUid(db, uid, { title, body: String(message).slice(0, 160), url: safeUrl }).catch(() => {});
  if (email) await enqueueNotificationEmail(db, uid, { title, message, url: safeUrl, app, eventId }).catch((error) => console.warn("notification email enqueue failed", String(error?.message || "error").slice(0, 100)));
  const botToken = String(process.env.TELEGRAM_BOT_TOKEN || "").trim();
  if (botToken) {
    const link = (await db.ref(`msdn/v3/users/${uid}/telegramLink`).get().catch(() => null))?.val?.();
    if (link?.chatId) await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chat_id: link.chatId, text: `${String(title).slice(0, 120)}\n${String(message).slice(0, 3500)}` }) }).catch(() => {});
  }
}

export async function notifyFounder(db, { title, message, url = "/fondateur/" }) {
  title = String(title).slice(0, 120);
  message = String(message).slice(0, 400);
  url = safeNotificationPath(url, "MSDN Fondateur");
  const accessSnap = await db.ref("founderCenter/access").get().catch(() => null);
  const access = accessSnap?.val?.() || {};
  const staff = new Set([FOUNDER_UID]);
  for (const [uid, a] of Object.entries(access)) if (a && a.status === "active" && /^[A-Za-z0-9_-]{5,128}$/.test(uid)) staff.add(uid);
  const createdAt = Date.now();
  const item = { title, message, createdAt, read: false };
  await Promise.all([...staff].map(async uid => {
    if (!await claimNotification(db, "staff", uid, title, message, url)) return;
    await db.ref(`msdn/v3/staffNotifications/${uid}`).push(item).catch(() => {});
    await pushToUid(db, uid, { title, body: String(message).slice(0, 160), url }).catch(() => {});
    await enqueueNotificationEmail(db, uid, { title, message, url, app: "MSDN Fondateur" }).catch((error) => console.warn("founder notification email enqueue failed", String(error?.message || "error").slice(0, 100)));
  }));
}
