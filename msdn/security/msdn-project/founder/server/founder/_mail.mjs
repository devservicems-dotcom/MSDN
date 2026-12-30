// Envoi des e-mails Fondateur via Gmail API OAuth (jeton de renouvellement chiffré dans Firebase).
// Aucun fallback Resend : la connexion Gmail du Fondateur est obligatoire pour les envois.
import { createDecipheriv, randomBytes } from 'node:crypto';
import { getDb } from './_shared.mjs';
import { mailHeaders } from './_mail-identity.mjs';

const TOKEN_PATH = 'msdn/v3/private/mail/google';
const escHtml = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Même normalisation que le Worker Membres : espaces et guillemets d'enveloppe seulement.
function cleanEnv(raw) {
  let value = String(raw ?? '').trim();
  if (value.length >= 2 && (value[0] === '"' || value[0] === "'") && value.at(-1) === value[0]) value = value.slice(1, -1).trim();
  return value;
}
function keyBytes() {
  const raw = cleanEnv(process.env.GMAIL_TOKEN_ENCRYPTION_KEY);
  if (/^[a-f0-9]{64}$/i.test(raw)) return Buffer.from(raw, 'hex');
  const b = Buffer.from(raw, 'base64');
  if (b.length !== 32) throw new Error('La clé GMAIL_TOKEN_ENCRYPTION_KEY manque ou est invalide sur le Worker Fondateur.');
  return b;
}
function decryptToken(box) {
  if (!box || box.v !== 1) throw new Error('Jeton Gmail chiffré introuvable ou invalide.');
  const decipher = createDecipheriv('aes-256-gcm', keyBytes(), Buffer.from(box.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(box.tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(box.data, 'base64')), decipher.final()]).toString('utf8');
}
export async function gmailAccessToken() {
  const record = (await getDb().ref(TOKEN_PATH).get()).val();
  if (record?.provider !== 'gmail' || !record.refreshToken) throw new Error('GMAIL_NOT_CONNECTED');
  const refreshToken = decryptToken(record.refreshToken);
  const clientId = cleanEnv(process.env.GOOGLE_OAUTH_CLIENT_ID);
  const clientSecret = cleanEnv(process.env.GOOGLE_OAUTH_CLIENT_SECRET);
  if (!clientId || !clientSecret) throw new Error('Les identifiants OAuth Google manquent sur le Worker Fondateur.');
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: 'refresh_token' })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) {
    const reason = String(data.error || 'token_refresh_failed');
    if (reason === 'invalid_grant') throw new Error('GMAIL_REAUTH_REQUIRED');
    if (reason === 'invalid_client') throw new Error('GOOGLE_CLIENT_REJECTED');
    throw new Error(`Gmail indisponible (${response.status}).`);
  }
  return { accessToken: data.access_token, sender: String(record.email || 'msdigitalnetworkofficiel@gmail.com'), scope: String(record.scope || '') };
}
function wrapBase64(value) { return String(value || '').replace(/.{1,76}/g, '$&\r\n').trim(); }
function mimeHeader(value) { return `=?UTF-8?B?${Buffer.from(String(value || ''), 'utf8').toString('base64')}?=`; }
function rawMessage({ to, subject, html, text, attachments, sender, role, unsubscribe }) {
  const boundary = `msdn_${randomBytes(16).toString('hex')}`;
  const lines = [
    ...mailHeaders({ role, mailbox: sender, unsubscribe }), `To: ${to}`, `Subject: ${mimeHeader(subject)}`,
    'MIME-Version: 1.0', `Content-Type: multipart/mixed; boundary="${boundary}"`, '',
    `--${boundary}`, 'Content-Type: multipart/alternative; boundary="alt_' + boundary + '"', '',
    `--alt_${boundary}`, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', wrapBase64(Buffer.from(String(text || ''), 'utf8').toString('base64')),
    `--alt_${boundary}`, 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', wrapBase64(Buffer.from(String(html || ''), 'utf8').toString('base64')),
    `--alt_${boundary}--`
  ];
  for (const file of attachments || []) {
    const filename = String(file.filename || 'document.pdf').replace(/[\r\n"\\]/g, '_').slice(0, 120);
    const content = String(file.content || '').replace(/[^A-Za-z0-9+/=]/g, '');
    if (!content) continue;
    lines.push(`--${boundary}`, `Content-Type: application/pdf; name="${filename}"`, 'Content-Transfer-Encoding: base64', `Content-Disposition: attachment; filename="${filename}"`, '', wrapBase64(content));
  }
  lines.push(`--${boundary}--`, '');
  return Buffer.from(lines.join('\r\n'), 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

// `role` : noreply (défaut), officiel ou support — voir _mail-identity.mjs.
export async function sendMail({ to, subject, html, text, attachments = [], role = 'noreply', unsubscribe = false }) {
  const recipient = String(to || '').trim();
  if (!/^\S+@\S+\.\S{2,}$/.test(recipient) || recipient.length > 254) return { ok: false, error: 'Adresse e-mail destinataire invalide.' };
  try {
    const { accessToken, sender } = await gmailAccessToken();
    const raw = rawMessage({ to: recipient, subject: String(subject || '').slice(0, 200), html, text, attachments, sender, role, unsubscribe });
    const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST', headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ raw })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.id) return { ok: false, status: response.status, error: `Gmail a refusé l’envoi (${response.status}).` };
    return { ok: true, id: String(data.id) };
  } catch (error) {
    const code = String(error?.message || '');
    if (code === 'GMAIL_NOT_CONNECTED') return { ok: false, skipped: true, error: 'Connecte d’abord le compte Gmail MSDN dans Fondateur → Paramètres.' };
    if (code === 'GMAIL_REAUTH_REQUIRED') return { ok: false, error: 'La connexion Google a expiré. Le Fondateur doit reconnecter Gmail.' };
    if (code === 'GOOGLE_CLIENT_REJECTED') return { ok: false, error: 'Google refuse GOOGLE_OAUTH_CLIENT_ID / GOOGLE_OAUTH_CLIENT_SECRET sur msdn-fondateur : mets la même paire que sur msdn-membres.' };
    return { ok: false, error: code.slice(0, 220) || 'Envoi e-mail impossible pour le moment.' };
  }
}
export { escHtml };
