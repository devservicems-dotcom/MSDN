// Envoi manuel (ou renvoi) du reçu PDF depuis le Founder Center.
// Le destinataire est lu dans le retrait Firebase, jamais depuis le navigateur.
import { appendAudit, cleanText, getDb, json, methodGuard, readBody, requireAccess } from "./founder/_shared.mjs";
import { sendWithdrawalReceiptEmail } from "./founder/_withdrawal-receipt-email.mjs";

const UID_RE = /^[A-Za-z0-9_-]{8,128}$/;
const ID_RE = /^[A-Za-z0-9_-]{5,128}$/;

export default async function handler(req) {
  const guard = methodGuard(req, ["POST"]);
  if (guard) return guard;
  try {
    const { user } = await requireAccess(req, "msdn.withdrawals.manage");
    const body = await readBody(req);
    const uid = cleanText(body.memberUid, 128);
    const id = cleanText(body.withdrawalId, 80);
    const note = cleanText(body.message, 1200);
    if (!UID_RE.test(uid) || !ID_RE.test(id)) return json({ ok: false, message: "Référence du retrait invalide." }, 400, req);
    const result = await sendWithdrawalReceiptEmail({ db: getDb(), uid, id, actorUid: user.uid, note, force: true });
    if (!result.ok) {
      const status = result.code === "REFERENCE_INVALID" ? 400 : result.code === "STATUS_NOT_READY" ? 409 : result.code === "EMAIL_INVALID" ? 422 : 503;
      return json({ ok: false, message: result.error || "Envoi du reçu impossible." }, status, req);
    }
    await appendAudit({ uid: user.uid, action: "withdrawal.receipt_email_sent", targetType: "withdrawal", targetId: id, details: { memberUid: uid, recipient: result.sentTo, resent: true } });
    return json({ ok: true, sentTo: result.sentTo, message: result.message }, 200, req);
  } catch (e) {
    const status = Number(e?.statusCode) || 500;
    return json({ ok: false, message: status === 403 ? "La permission de gestion des retraits n’est pas attribuée à ce compte." : status === 401 ? "Session invalide. Reconnecte-toi." : "Envoi du reçu impossible pour le moment." }, status, req);
  }
}
