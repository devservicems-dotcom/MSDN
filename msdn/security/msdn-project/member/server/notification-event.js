// Point d'entrée des notifications envoyées par les autres applications MSDN.
// - MS Agent Studio et MSDN Web Builder : jeton interne MSDN_WORKER_INTERNAL_TOKEN (liaison de service) + uid.
// - MSDN AI Growth et MS AI Manager : jeton Firebase de l'utilisateur ; la notification ne va qu'à lui.
import { getAuth } from "firebase-admin/auth";
import { timingSafeEqual } from "node:crypto";
import { getDatabase } from "./_cloudflare-database.js";
import { memberAdminApp, notifyMember } from "./_notify.js";

const INTERNAL_APPS = new Set(["MS AGENT STUDIO", "MSDN Web Builder"]);
const USER_APPS = new Set(["MSDN AI Growth", "MS AI Manager"]);
const DEFAULT_URLS = {
  "MSDN Web Builder": "/builder/",
  "MSDN AI Growth": "/growth/",
  "MS AI Manager": "/manager/",
  "MS AGENT STUDIO": "/agent-studio/",
};
const UID_RE = /^[A-Za-z0-9_-]{5,128}$/;
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

function isInternalToken(token) {
  const secret = String(process.env.MSDN_WORKER_INTERNAL_TOKEN || "").trim();
  if (secret.length < 32 || !token) return false;
  const a = Buffer.from(token), b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function createNotificationEventHandler(deps = {}) {
  const verify = deps.verifyIdToken || (async (token) => (await getAuth(memberAdminApp()).verifyIdToken(token, true)));
  const database = deps.getDb || (() => getDatabase(memberAdminApp()));
  const notify = deps.notify || notifyMember;

  return async function handler(req) {
    if (req.method !== "POST") return json({ ok: false, message: "Méthode non autorisée." }, 405);
    const header = req.headers.get("authorization") || "";
    const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
    if (!token) return json({ ok: false, message: "Authentification requise." }, 401);

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") return json({ ok: false, message: "Requête invalide." }, 400);
    const app = String(body.app || "");
    const title = String(body.title || "").trim().slice(0, 120);
    const message = String(body.message || "").trim().slice(0, 400);
    if (!title || !message) return json({ ok: false, message: "Titre et message requis." }, 400);

    let uid = "";
    if (isInternalToken(token)) {
      if (!INTERNAL_APPS.has(app)) return json({ ok: false, message: "Application non autorisée." }, 403);
      uid = String(body.uid || "");
    } else {
      if (!USER_APPS.has(app)) return json({ ok: false, message: "Application non autorisée." }, 403);
      try { uid = String((await verify(token)).uid || ""); }
      catch { return json({ ok: false, message: "Session invalide ou expirée." }, 401); }
    }
    if (!UID_RE.test(uid)) return json({ ok: false, message: "Destinataire invalide." }, 400);

    try {
      const result = await notify(database(), uid, {
        title, message, app, url: DEFAULT_URLS[app],
        eventId: String(body.eventId || "").slice(0, 120),
        email: body.email !== false,
      });
      return json({ ok: true, deduplicated: Boolean(result?.deduplicated) });
    } catch (error) {
      console.error("notification-event", String(error?.message || error).slice(0, 120));
      return json({ ok: false, message: "Notification momentanément indisponible." }, 503);
    }
  };
}

export default createNotificationEventHandler();
