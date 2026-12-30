// Notifications centralisées : une écriture dans la liste de l'application concernée + un envoi Web Push si configuré.
// Membres : notifications/<uid> (lu par l'espace Membres). Fondateur : msdn/v3/notifications/<fondateur> (lu par « Mes notifications »).
import { pushToUid } from "./_push-helper.js";
import { FOUNDER_UID } from "./_team.js";
import { createHash } from "node:crypto";

const EMAIL_QUEUE = "msdn/v3/notificationEmailQueue";

function safeMemberNotificationPath(value) {
  const url = String(value || "");
  const roots = ["/utilisateur/", "/shop/", "/livreur/", "/growth/", "/agent-studio/", "/manager/"];
  return url.startsWith("/") && !url.startsWith("//") && !url.includes("\\") && roots.some((root) => url.startsWith(root)) ? url.slice(0, 500) : "/utilisateur/";
}
function safeFounderNotificationPath(value) {
  const url = String(value || "");
  return url.startsWith("/fondateur/") && !url.startsWith("//") && !url.includes("\\") ? url.slice(0, 500) : "/fondateur/";
}
async function queueFounderEmail(db, uid, { title, message, url, eventId, app = "MSDN Fondateur" }) {
  if (!/^[A-Za-z0-9_-]{5,128}$/.test(String(uid || ""))) return;
  const safeApp = app === "MSDN Membres" ? app : "MSDN Fondateur";
  const defaultUrl = safeApp === "MSDN Membres" ? "/utilisateur/" : "/fondateur/";
  const roots = safeApp === "MSDN Membres" ? ["/utilisateur/", "/shop/"] : ["/fondateur/"];
  const safeUrl = roots.some((root) => String(url || "").startsWith(root)) ? String(url).slice(0, 500) : defaultUrl;
  const now = Date.now();
  const bucket = Math.floor(now / 600000);
  const identity = String(eventId || "").trim();
  const id = createHash("sha256").update(identity
    ? [uid, safeApp, "event", identity].join("\n")
    : [uid, safeApp, title, message, safeUrl, bucket].join("\n")
  ).digest("hex").slice(0, 40);
  const payload = { app: safeApp, title: String(title).slice(0, 120), message: String(message).slice(0, 400), url: safeUrl, eventId: String(eventId || "").slice(0, 120), status: "pending", attempts: 0, nextAttemptAt: now, createdAt: now };
  await db.ref(`${EMAIL_QUEUE}/${uid}/${id}`).transaction(current => current?.status === "sent" || current?.status === "skipped" ? undefined : (current || payload)).catch(() => {});
}

/** Shared transactional email queue used by Founder actions; delivery is processed by the Member Cron. */
export async function enqueueNotificationEmail(db, uid, options = {}) {
  return queueFounderEmail(db, uid, options);
}

// Même alerte (titre, texte, lien) pour la même personne : une seule fois par 10 minutes.
async function firstTime(db, uid, title, message, url) {
  const key = createHash("sha256").update([title, message, url].join("\n")).digest("hex").slice(0, 40);
  const now = Date.now();
  try {
    const tx = await db.ref(`msdn/v3/notificationDedupe/founder/${uid}/recent`).transaction((current) => {
      const recent = Object.fromEntries(Object.entries(current || {}).filter(([, t]) => now - Number(t) < 600000).slice(-20));
      if (recent[key]) return;
      recent[key] = now;
      return recent;
    });
    return Boolean(tx.committed);
  } catch { return true; }
}

export async function notifyMember(db, uid, { title, message, url = "/utilisateur/", email = true, eventId = "" }) {
  if (!uid) return;
  url = safeMemberNotificationPath(url);
  if (!await firstTime(db, uid, title, message, url)) return;
  const createdAt = Date.now();
  await db.ref(`msdn/v3/notifications/${uid}`).push({ title: String(title).slice(0, 120), message: String(message).slice(0, 400), createdAt, read: false }).catch(() => {});
  await pushToUid(db, uid, { title: String(title).slice(0, 120), body: String(message).slice(0, 160), url }).catch(() => {});
  if (email) await queueFounderEmail(db, uid, { title, message, url, app: "MSDN Membres", eventId: eventId || `founder-member-${createdAt}` });
}

export async function notifyFounder(db, { title, message, url = "/fondateur/" }) {
  url = safeFounderNotificationPath(url);
  // Alerte du staff : une copie pour chaque cofondateur actif (et le fondateur principal),
  // dans leur liste « staffNotifications » — jamais dans la cloche de l'App Membres.
  const createdAt = Date.now();
  const accessSnap = await db.ref("founderCenter/access").get().catch(() => null);
  const access = accessSnap?.val?.() || {};
  const staff = new Set([FOUNDER_UID]);
  for (const [uid, a] of Object.entries(access)) if (a && a.status === "active" && /^[A-Za-z0-9_-]{5,128}$/.test(uid)) staff.add(uid);
  const item = { title: String(title).slice(0, 120), message: String(message).slice(0, 400), createdAt, read: false };
  await Promise.all([...staff].map(async uid => {
    if (!await firstTime(db, uid, title, message, url)) return;
    await db.ref(`msdn/v3/staffNotifications/${uid}`).push(item).catch(() => {});
    await pushToUid(db, uid, { title: String(title).slice(0, 120), body: String(message).slice(0, 160), url }).catch(() => {});
    await queueFounderEmail(db, uid, { title, message, url, eventId: `founder-${createdAt}-${title}` });
  }));
}
