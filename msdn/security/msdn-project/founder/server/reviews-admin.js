// Relecture des avis de la page de présentation (Centre Fondateur).
import { getDb, json, methodGuard, readBody, requireAccess, appendAudit } from "./founder/_shared.mjs";
import { hasPermission } from "./founder/policy.mjs";

const ROOT = "msdn/v3/platformReviews";
const UID_RE = /^[A-Za-z0-9_-]{5,128}$/;

export default async function handler(req) {
  const guard = methodGuard(req, ["GET", "POST"]);
  if (guard) return guard;
  try {
    const { user, access, owner } = await requireAccess(req, "msdn.community.read");
    const canModerate = owner || hasPermission(access, "msdn.support.manage");
    const db = getDb();
    if (req.method === "GET") {
      const all = (await db.ref(ROOT).limitToLast(300).get()).val() || {};
      const order = { pending: 0, approved: 1, rejected: 2 };
      const items = Object.entries(all)
        .filter(([, r]) => r && typeof r === "object")
        .map(([uid, r]) => ({ uid, name: r.name, app: r.app, rating: r.rating, text: r.text, status: r.status, reply: r.reply || "", createdAt: r.createdAt }))
        .sort((a, b) => (order[a.status] ?? 3) - (order[b.status] ?? 3) || Number(b.createdAt) - Number(a.createdAt));
      return json({ ok: true, items, canModerate }, 200, req);
    }
    if (!canModerate) return json({ ok: false, message: "Modération réservée au fondateur et à l’équipe support." }, 403, req);
    const body = await readBody(req);
    const uid = String(body.uid || "");
    const action = String(body.action || "");
    if (!UID_RE.test(uid)) return json({ ok: false, message: "Avis invalide." }, 400, req);
    const ref = db.ref(`${ROOT}/${uid}`);
    const current = (await ref.get()).val();
    if (!current) return json({ ok: false, message: "Avis introuvable." }, 404, req);
    if (action === "approve") await ref.update({ status: "approved", reviewedAt: Date.now(), reviewedBy: user.uid });
    else if (action === "reject") await ref.update({ status: "rejected", reviewedAt: Date.now(), reviewedBy: user.uid });
    else if (action === "reply") {
      const reply = String(body.reply || "").trim().slice(0, 500);
      if (!reply) return json({ ok: false, message: "Réponse vide." }, 400, req);
      await ref.update({ reply, repliedAt: Date.now() });
    } else if (action === "delete") await ref.remove();
    else return json({ ok: false, message: "Action inconnue." }, 400, req);
    if (action === "approve" || action === "reply") {
      await db.ref(`msdn/v3/notifications/${uid}`).push({
        title: action === "approve" ? "Ton avis est publié" : "MS Digital Network a répondu à ton avis",
        message: action === "approve" ? "Merci ! Ton avis est maintenant visible sur la page de présentation." : "Retrouve la réponse sous ton avis sur la page de présentation.",
        createdAt: Date.now(),
        read: false,
      }).catch(() => {});
    }
    await appendAudit({ uid: user.uid, action: `review.${action}`, targetType: "review", targetId: uid }).catch(() => {});
    return json({ ok: true, message: { approve: "Avis publié.", reject: "Avis refusé.", reply: "Réponse publiée.", delete: "Avis supprimé." }[action] }, 200, req);
  } catch (e) {
    const status = Number(e?.statusCode) || 500;
    return json({ ok: false, message: status < 500 ? String(e.message) : "Avis indisponibles pour le moment." }, status, req);
  }
}
