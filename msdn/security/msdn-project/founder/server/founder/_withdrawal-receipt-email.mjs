// Envoi centralisé du reçu PDF de retrait. L'envoi e-mail est secondaire :
// une indisponibilité de Resend ne doit jamais annuler un retrait déjà enregistré.
import { sendMail, escHtml } from './_mail.mjs';
import { buildPdf } from '../_pdf.js';

const ROOT = 'msdn/v3';
const UID_RE = /^[A-Za-z0-9_-]{8,128}$/;
const ID_RE = /^[A-Za-z0-9_-]{5,128}$/;
const money = (value) => `${Math.round(Number(value) || 0).toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ')} FCFA`;
function toBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export async function sendWithdrawalReceiptEmail({ db, uid, id, actorUid = '', note = '', force = false }) {
  if (!db || !UID_RE.test(String(uid || '')) || !ID_RE.test(String(id || ''))) {
    return { ok: false, code: 'REFERENCE_INVALID', error: 'Référence du retrait invalide.' };
  }
  const versionedPath = `${ROOT}/withdrawalRequests/${uid}/${id}`;
  const legacyPath = `withdrawalRequests/${uid}/${id}`;
  const versionedSnap = await db.ref(versionedPath).get();
  const ref = db.ref(versionedSnap.exists() ? versionedPath : legacyPath);
  const snapshot = versionedSnap.exists() ? versionedSnap : await ref.get();
  const record = snapshot.val();
  const status = String(record?.status || '').toLowerCase();
  if (!record || !['approved', 'paid'].includes(status)) {
    return { ok: false, code: 'STATUS_NOT_READY', error: 'Le reçu est disponible après approbation du retrait.' };
  }
  if (!force && record.receiptEmailSentAt) {
    return { ok: true, alreadySent: true, sentTo: String(record.receiptEmailSentTo || record.email || ''), message: 'Le reçu a déjà été envoyé par e-mail.' };
  }

  const profileSnapshot = await db.ref(`${ROOT}/users/${uid}`).get();
  const profile = profileSnapshot.val() || {};
  const email = String(record.email || profile.email || '').trim();
  if (!/^\S+@\S+\.\S{2,}$/.test(email) || email.length > 120) {
    return { ok: false, code: 'EMAIL_INVALID', error: 'Aucune adresse e-mail valide n’est enregistrée pour ce membre.' };
  }
  const name = String(record.name || profile.name || profile.displayName || 'Membre').slice(0, 80);
  const amount = Number(record.amount) || 0;
  const fee = Number(record.fee) || 0;
  const net = Number(record.net) || amount - fee;
  const paid = status === 'paid';
  const reference = String(record.payoutReference || '—').slice(0, 120);
  const subject = paid ? `Confirmation de versement MSDN — ${id}` : `Validation de ton retrait MSDN — ${id}`;
  const systemText = paid
    ? `Ton versement de retrait a été marqué comme payé. Montant net : ${money(net)}. Référence : ${reference}. Le reçu officiel est joint à cet e-mail.`
    : `Ta demande de retrait a été approuvée. Montant net prévu : ${money(net)}. Le versement n'est pas encore confirmé. Le reçu d'approbation est joint à cet e-mail.`;
  const cleanNote = String(note || '').slice(0, 1200);
  const fullText = `Bonjour ${name},\n\n${systemText}${cleanNote ? `\n\nMessage de l'équipe :\n${cleanNote}` : ''}\n\nCordialement,\nL'équipe MS Digital Network`;
  const fullHtml = `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;padding:24px 12px;background:#f1f5fc;font-family:Arial,sans-serif;color:#0b1f44"><table role="presentation" width="100%"><tr><td align="center"><table width="100%" style="max-width:560px;background:#ffffff;border-radius:18px;overflow:hidden"><tr><td style="background:#0b1f44;padding:26px;text-align:center;color:#b9d4f8;font-weight:bold;letter-spacing:.16em"><img src="https://msdn-membres.msdigitalnetwork.workers.dev/icons/icon-192.png" width="64" height="64" alt="MS Digital Network" style="display:block;margin:0 auto 10px;border-radius:14px"><div>MS DIGITAL NETWORK</div></td></tr><tr><td style="padding:28px"><h1 style="color:#0b1f44;font-size:22px">${escHtml(paid ? 'Confirmation de versement' : 'Retrait approuvé')}</h1><p>Bonjour ${escHtml(name)},</p><p style="line-height:1.6">${escHtml(systemText)}</p>${cleanNote ? `<p><strong>Message de l'équipe :</strong><br>${escHtml(cleanNote).replace(/\n/g, '<br>')}</p>` : ''}<p>Cordialement,<br>L'équipe MS Digital Network</p></td></tr><tr><td style="background:#0b1f44;padding:18px;text-align:center;color:#b9d4f8;font-size:12px"><span style="color:#b9d4f8">© 2026 MS DIGITAL NETWORK. Tous droits réservés.</span></td></tr></table></td></tr></table></body></html>`;
  const pdf = await buildPdf([
    { text: paid ? 'REÇU DE VERSEMENT' : "AVIS D'APPROBATION DE RETRAIT", size: 17, bold: true },
    { text: `Référence : ${id}`, size: 10, gap: 8 }, { text: '', rule: true },
    { text: `Membre : ${name}` }, { text: `UID : ${uid}`, size: 9 }, { text: `E-mail : ${email}` },
    { text: `Montant demandé : ${money(amount)}` }, { text: `Frais : ${money(fee)}` },
    { text: `Montant net : ${money(net)}`, bold: true },
    { text: `Statut : ${paid ? 'Payé' : 'Approuvé — versement en attente'}`, bold: true },
    { text: `Moyen : ${String(record.method || '—').slice(0, 50)}` },
    { text: `Destinataire : ${String(record.recipient || '—').slice(0, 70)}` },
    { text: `Référence de versement : ${reference}` }, { text: '', rule: true, gap: 12 },
    { text: 'Document généré automatiquement par MS Digital Network. Il ne remplace pas le justificatif du prestataire.', size: 8 }
  ], { brand: 'MS DIGITAL NETWORK', sub: 'Founder Center · Document de retrait' });

  const sent = await sendMail({
    to: email,
    subject,
    html: fullHtml,
    text: fullText,
    attachments: [{ filename: `recu-retrait-${id}.pdf`, content: toBase64(pdf) }]
  });
  const at = Date.now();
  if (!sent.ok) {
    await ref.update({ receiptEmailTriedAt: at, receiptEmailError: String(sent.error || 'Envoi e-mail impossible.').slice(0, 240) }).catch(() => {});
    return { ok: false, code: 'EMAIL_SEND_FAILED', error: sent.error || 'Envoi e-mail impossible.' };
  }
  await ref.update({
    receiptEmailSentAt: at,
    receiptEmailSentBy: String(actorUid || 'system').slice(0, 128),
    receiptEmailSentTo: email,
    receiptEmailMessageId: String(sent.id || '').slice(0, 180),
    receiptEmailError: null
  });
  return { ok: true, sentTo: email, messageId: String(sent.id || ''), message: `E-mail envoyé à ${email} avec le reçu PDF en pièce jointe.` };
}
