// Notifications personnelles du Fondateur connecté : lecture, marquage lu et suppression.
import { getDb, json, methodGuard, readBody, requireAccess } from "./founder/_shared.mjs";
const ROOT = "msdn/v3";
const ID_RE = /^[A-Za-z0-9_-]{5,64}$/;
export default async function handler(req) {
  const guard = methodGuard(req, ["GET", "POST"]);
  if (guard) return guard;
  try {
    const body = req.method === "POST" ? await readBody(req) : {};
    // Chaque cofondateur actif lit ses propres alertes (pas de permission supplémentaire requise).
    const { user } = await requireAccess(req, null);
    const db = getDb();
    const base = `${ROOT}/staffNotifications/${user.uid}`;
    if (req.method === "GET") {
      const snap = await db.ref(base).limitToLast(200).get();
      const items = Object.entries(snap.val() || {})
        .filter(([id, v]) => ID_RE.test(id) && v && typeof v === "object")
        // Les alertes de conversation sont déjà visibles dans la boîte support :
        // ne pas les dupliquer dans les notifications personnelles ni leur compteur.
        .filter(([, v]) => !["support_message", "support_staff_reply", "support", "chat_message"].includes(String(v.type || v.kind || "").toLowerCase()))
        .filter(([, v]) => v.deleted !== true && v.hidden !== true && v.visible !== false)
        .map(([id, v]) => ({ id, title: String(v.title || "Notification").slice(0, 120), message: String(v.message || v.body || "").slice(0, 400), createdAt: Number(v.createdAt || v.at || 0) || 0, read: v.read === true }))
        .sort((a, b) => b.createdAt - a.createdAt);
      return json({ ok: true, items, unread: items.filter(x => !x.read).length }, 200, req);
    }
    const id = String(body.id || "");
    if (body.action === "delete") {
      if (!ID_RE.test(id)) return json({ ok: false, message: "Notification invalide." }, 400, req);
      await db.ref(`${base}/${id}`).remove();
    } else if (body.action === "mark-read") {
      if (!ID_RE.test(id)) return json({ ok: false, message: "Notification invalide." }, 400, req);
      await db.ref(`${base}/${id}`).update({ read: true, readAt: Date.now() });
    } else if (body.action === "mark-all-read") {
      const snap = await db.ref(base).limitToLast(200).get();
      const updates = {};
      for (const key of Object.keys(snap.val() || {})) if (ID_RE.test(key)) updates[`${base}/${key}/read`] = true;
      if (Object.keys(updates).length) await db.ref().update(updates);
    } else return json({ ok: false, message: "Action inconnue." }, 400, req);
    return json({ ok: true }, 200, req);
  } catch (e) {
    const status = Number(e?.statusCode) || 500;
    return json({ ok: false, message: status === 403 ? "La permission Notifications n’est pas attribuée à ce compte." : "Notifications indisponibles pour le moment." }, status, req);
  }
}
