// Préférence « e-mails de compte » du membre connecté (les alertes dans l'application restent actives).
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "./_cloudflare-database.js";
import { memberAdminApp } from "./_notify.js";

const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

export function createNotificationPreferencesHandler(deps = {}) {
  const verify = deps.verifyIdToken || (async (token) => (await getAuth(memberAdminApp()).verifyIdToken(token, true)));
  const database = deps.getDb || (() => getDatabase(memberAdminApp()));

  return async function handler(req) {
    if (req.method !== "GET" && req.method !== "POST") return json({ ok: false, message: "Méthode non autorisée." }, 405);
    const header = req.headers.get("authorization") || "";
    const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
    if (!token) return json({ ok: false, message: "Authentification requise." }, 401);
    let user;
    try { user = await verify(token); }
    catch { return json({ ok: false, message: "Session invalide ou expirée. Reconnecte-toi." }, 401); }

    try {
      const ref = database().ref(`msdn/v3/notificationPreferences/${user.uid}`);
      if (req.method === "POST") {
        const body = await req.json().catch(() => null);
        if (typeof body?.transactionalEmail !== "boolean") return json({ ok: false, message: "Choix invalide." }, 400);
        await ref.update({ transactionalEmail: body.transactionalEmail, updatedAt: Date.now() });
        return json({
          ok: true,
          transactionalEmail: body.transactionalEmail,
          emailVerified: user.email_verified === true,
          message: body.transactionalEmail ? "E-mails de compte activés." : "E-mails de compte désactivés.",
        });
      }
      const pref = (await ref.get()).val() || {};
      return json({ ok: true, transactionalEmail: pref.transactionalEmail !== false, emailVerified: user.email_verified === true });
    } catch (error) {
      console.error("notification-preferences", String(error?.message || error).slice(0, 120));
      return json({ ok: false, message: "Préférence momentanément indisponible." }, 503);
    }
  };
}

export default createNotificationPreferencesHandler();
