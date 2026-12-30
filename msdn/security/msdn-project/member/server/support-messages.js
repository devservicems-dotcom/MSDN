// Discussion avec le support : chaque membre ne lit et n'écrit que dans son fil.
// Si le fondateur est indisponible, l'assistant IA répond tout de suite. Chaque message prévient le destinataire.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { pushToUid } from "./_push-helper.js";
import { enqueueNotificationEmail } from "./_notify.js";
import { plainAnswer } from "./ai-assistant.js";
import { generateGeminiText } from "./_gemini.js";

const DB_ROOT = "msdn/v3";
// Un message n'est visible du membre que pendant 48 h ; le ticket se ferme automatiquement après 48 h sans activité.
const SUPPORT_WINDOW_MS = 48 * 60 * 60 * 1000;
const FOUNDER_UID = "8hq8VLvE3VXVPNANM6kyuWmw4k43";
const CLOUD_RE = /^https:\/\/res\.cloudinary\.com\/[A-Za-z0-9_-]+\/image\/upload\/[A-Za-z0-9_\-./%]+$/;
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON, databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error("Server Firebase non configuré");
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL: databaseURL.trim() });
}
function safeAttachment(a) {
  if (!a || typeof a !== "object" || !CLOUD_RE.test(String(a.url || ""))) return null;
  return { url: String(a.url).slice(0, 500), name: String(a.name || "image").slice(0, 80), type: String(a.type || "image").slice(0, 40) };
}
const safeHttps = (u) => (/^https:\/\/[^\s]+$/.test(String(u || "")) ? String(u).slice(0, 500) : "");

// Réponse de l'assistant IA (Gemini). Retourne null si la clé est absente ou si l'appel échoue.
async function assistantReply(history, memberName) {
  const key = (process.env.GEMINI_API_KEY || "").trim();
  if (!key) return null;
  const system = `Tu es l’assistant de MS Digital Network, en discussion avec ${memberName || "un membre"}. ` +
    "Réponds en français, avec chaleur et clarté, en 3 à 6 phrases. Texte brut uniquement : pas d’astérisques ni de titres Markdown. Utilise 1 ou 2 émojis discrets et utiles, jamais en série. " +
    "Pour toute décision (retrait, validation, paiement, compte suspendu), dis que l’équipe du fondateur la traitera et que le membre recevra une notification. " +
    "Ne promets jamais un montant ni une validation.";
  const contents = history.map((m) => ({ role: m.from === "member" ? "user" : "model", content: String(m.text || "").slice(0, 1000) }));
  try {
    const result = await generateGeminiText({
      apiKey: key, model: process.env.GEMINI_MODEL || "gemini-flash-latest",
      systemInstruction: system, contents, temperature: 0.4, maxOutputTokens: 500,
      signal: AbortSignal.timeout(20000)
    });
    return result.ok && result.text ? plainAnswer(result.text).slice(0, 1500) : null;
  } catch { return null; }
}

export default async function handler(req) {
  if (req.method !== "GET" && req.method !== "POST") return json({ message: "Méthode non autorisée." }, 405);
  try {
    const app = adminApp();
    const h = req.headers.get("authorization") || "", bearer = h.startsWith("Bearer ") ? h.slice(7) : "";
    if (!bearer) return json({ ok: false, message: "Authentification requise." }, 401);
    const user = await getAuth(app).verifyIdToken(bearer, true);
    const db = getDatabase(app);
    const threadRef = db.ref(`${DB_ROOT}/supportThreads/${user.uid}`);
    const availability = (await db.ref(`${DB_ROOT}/publicConfig/supportAvailability`).get()).val() || {};
    const available = availability.available !== false;

    if (req.method === "GET") {
      const snap = await threadRef.limitToLast(100).get();
      const ticket = (await db.ref(`${DB_ROOT}/supportTicketMeta/${user.uid}`).get()).val() || {};
      const ticketStatus = ["open", "pending", "closed"].includes(ticket.status) ? ticket.status : "open";
      const visibleSince = Date.now() - SUPPORT_WINDOW_MS;
      const messages = Object.entries(snap.val() || {})
        .filter(([, m]) => ticketStatus !== "closed" && m && typeof m === "object" && Number(m.at) >= visibleSince)
        .map(([id, m]) => ({ id, from: m.from === "support" ? "support" : m.from === "assistant" ? "assistant" : "member", text: String(m.text || "").slice(0, 2000), at: Number(m.at) || 0, attachment: safeAttachment(m.attachment) }))
        .sort((a, b) => a.at - b.at);
      const founderSnap = await db.ref(`${DB_ROOT}/users/${FOUNDER_UID}`).get();
      const founderProfile = founderSnap.val() || {};
      return json({ ok: true, messages, available, founderAvatar: safeHttps(founderProfile.avatarUrl), ticket: { id: messages.length ? `MSDN-${user.uid.replace(/[^A-Za-z0-9]/g, "").slice(-8).toUpperCase()}` : "", status: ticketStatus, updatedAt: Number(ticket.updatedAt) || 0 } });
    }

    const body = await req.json().catch(() => ({}));
    const text = String(body.text || "").trim();
    const attachment = body.attachment ? safeAttachment(body.attachment) : null;
    if (body.attachment && !attachment) return json({ ok: false, message: "Pièce jointe refusée." }, 400);
    if (text.length < 2 && !attachment) return json({ ok: false, message: "Message : au moins 2 caractères ou une image." }, 400);
    if (text.length > 2000) return json({ ok: false, message: "Message : 2000 caractères maximum." }, 400);

    // Pass actif requis pour écrire au support (le Fondateur reste autorisé à répondre).
    const senderProfile = (await db.ref(`${DB_ROOT}/users/${user.uid}`).get()).val() || {};
    if (String(senderProfile.planStatus || "").toLowerCase() !== "active" && user.uid !== FOUNDER_UID) return json({ ok: false, message: "Un Pass actif est requis pour écrire au support." }, 403);
    const at = Date.now();
    const previousTicket = (await db.ref(`${DB_ROOT}/supportTicketMeta/${user.uid}`).get()).val() || {};
    if (previousTicket.status === "closed") {
      await Promise.all([threadRef.remove(), db.ref(`${DB_ROOT}/supportClaims/${user.uid}`).remove()]);
    }
    const messageRef = threadRef.push();
    await db.ref().update({
      [`${DB_ROOT}/supportThreads/${user.uid}/${messageRef.key}`]: { from: "member", text, at, ...(attachment ? { attachment } : {}) },
      [`${DB_ROOT}/supportTicketMeta/${user.uid}`]: { status: "open", updatedAt: at, updatedBy: user.uid }
    });
    const profile = (await db.ref(`${DB_ROOT}/users/${user.uid}`).get()).val() || {};
    const memberName = String(profile.name || "Membre").slice(0, 80);
    const preview = (text || "📎 Image").slice(0, 160);

    // Alerte au fondateur principal et à chaque cofondateur explicitement
    // autorisé à consulter le support. Les autres comptes ne reçoivent rien.
    const accessSnap = await db.ref('founderCenter/access').get().catch(() => null);
    const recipients = new Set([FOUNDER_UID]);
    for (const [staffUid, access] of Object.entries(accessSnap?.val() || {})) {
      if (staffUid === user.uid || access?.status !== 'active') continue;
      const perms = Array.isArray(access.permissions) ? access.permissions : [];
      if (access.role === 'owner' || perms.includes('*') || perms.includes('msdn.support.read') || perms.includes('msdn.support.manage')) recipients.add(staffUid);
    }
    await Promise.all([...recipients].map(async staffUid => {
      await db.ref(`${DB_ROOT}/staffNotifications/${staffUid}`).push({ type: "support_message", threadUid: user.uid, title: "Nouveau message au support", message: `${memberName} : ${preview}`, createdAt: at, read: false }).catch(() => {});
      await pushToUid(db, staffUid, { title: "Nouveau message au support", body: `${memberName} : ${preview}`.slice(0, 160), url: "/fondateur/" }).catch(() => {});
      await enqueueNotificationEmail(db, staffUid, { title: "Nouveau message au support", message: `${memberName} : ${preview}`, url: "/fondateur/", app: "MSDN Fondateur", eventId: `support-member:${user.uid}:${messageRef.key}` }).catch(() => {});
    }));

    // Équipe indisponible : l'assistant répond tout de suite.
    let ai = false;
    if (!available) {
      const snap = await threadRef.limitToLast(12).get();
      const history = Object.values(snap.val() || {}).filter((m) => m && typeof m === "object").sort((a, b) => (Number(a.at) || 0) - (Number(b.at) || 0));
      const reply = (await assistantReply(history, memberName)) || "Merci pour ton message. L’équipe te répondra dès que possible.";
      const replyAt = Date.now();
      await threadRef.push({ from: "assistant", text: reply, at: replyAt });
      await db.ref(`${DB_ROOT}/notifications/${user.uid}`).push({ title: "Réponse de l’assistant MSDN", message: reply.slice(0, 240), createdAt: replyAt, read: false }).catch(() => {});
      await pushToUid(db, user.uid, { title: "Réponse de l’assistant MSDN", body: reply.slice(0, 160), url: "/utilisateur/" }).catch(() => {});
      await enqueueNotificationEmail(db, user.uid, { title: "Réponse de l’assistant MSDN", message: reply.slice(0, 400), url: "/utilisateur/", app: "MSDN Membres", eventId: `support-assistant:${user.uid}:${replyAt}` }).catch(() => {});
      ai = true;
    }
    return json({ ok: true, at, ai, available });
  } catch (e) {
    // Le détail reste dans les journaux Cloudflare ; aucune donnée sensible n'est renvoyée au navigateur.
    console.error("support-messages", String(e?.code || e?.name || "SUPPORT_ERROR").slice(0, 80));
    const code = String(e?.code || "");
    if (code === "auth/id-token-expired" || code === "auth/argument-error" || code === "auth/invalid-id-token") {
      return json({ ok: false, code: "SESSION_EXPIRED", message: "Ta session a expiré. Déconnecte-toi puis reconnecte-toi." }, 401);
    }
    return json({ ok: false, code: "SUPPORT_UNAVAILABLE", message: "Le support est momentanément indisponible. Réessaie dans quelques instants." }, 503);
  }
}
