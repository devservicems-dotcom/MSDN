// MSDN MAIL CENTER : envoi, historique et réponses via l'API Gmail. Réservé au Fondateur principal.
import { getDb, json, methodGuard, readBody, requireAccess, appendAudit } from './founder/_shared.mjs';
import { gmailAccessToken, escHtml } from './founder/_mail.mjs';
import { mailHeaders } from './founder/_mail-identity.mjs';
import { FOUNDER_UID } from './_totp.js';

const SENT = 'msdn/v3/private/mail/center/sent';
const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me';
export const SIGNATURE = 'MS DIGITAL NETWORK (MSDN)\nhttps://msdigitalnetwork.site';
const EMAIL = /^[^\s@<>(),;:"\\]+@[^\s@<>(),;:"\\]+\.[^\s@<>(),;:"\\]{2,}$/;
const REQUEST_ID = /^\d{13}-[a-z0-9]{8,24}$/;
const MESSAGE_ID = /^[A-Za-z0-9_-]{6,64}$/;

const oneLine = (value, max) => String(value ?? '').replace(/[\u0000-\u001F\u007F]+/g, ' ').trim().slice(0, max);
const encodeWord = (value) => {
  // Mots encodés courts (RFC 2047), sans couper un caractère.
  const parts = []; let chunk = '';
  for (const char of value) {
    if (Buffer.byteLength(chunk + char) > 42) { parts.push(chunk); chunk = ''; }
    chunk += char;
  }
  parts.push(chunk);
  return parts.map((p) => `=?UTF-8?B?${Buffer.from(p).toString('base64')}?=`).join('\r\n ');
};
const wrap = (value) => Buffer.from(value, 'utf8').toString('base64').replace(/.{1,76}/g, '$&\r\n').trim();

export function buildRawMessage({ to, subject, message, sender, messageId = '', inReplyTo = '', references = '' }) {
  const text = `${message.replace(/\r\n?/g, '\n').trimEnd()}\n\n-- \n${SIGNATURE}\n`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;white-space:pre-wrap">${escHtml(message.trimEnd())}</div><p style="font-family:Arial,sans-serif;font-size:13px;color:#475569;border-top:1px solid #dbe3f0;padding-top:12px;margin-top:24px"><b>MS DIGITAL NETWORK (MSDN)</b><br><a href="https://msdigitalnetwork.site">https://msdigitalnetwork.site</a></p>`;
  const boundary = `msdn_center_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
  const lines = [
    ...mailHeaders({ role: 'officiel', mailbox: sender }),
    `To: ${to}`,
    `Subject: ${encodeWord(subject)}`,
    ...(messageId ? [`Message-ID: ${oneLine(messageId, 250)}`] : []),
    ...(inReplyTo ? [`In-Reply-To: ${inReplyTo}`, `References: ${`${references} ${inReplyTo}`.trim()}`] : []),
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`, '',
    `--${boundary}`, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', wrap(text),
    `--${boundary}`, 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', wrap(html),
    `--${boundary}--`, '',
  ];
  return Buffer.from(lines.join('\r\n'), 'utf8').toString('base64url');
}

class MailError extends Error {
  constructor(code, message, status = 400) { super(message); this.code = code; this.statusCode = status; }
}

function friendly(error) {
  const code = String(error?.message || '');
  if (code === 'GMAIL_NOT_CONNECTED') return new MailError(code, 'Gmail n’est pas connecté. Connecte le compte officiel.', 409);
  if (code === 'GMAIL_REAUTH_REQUIRED') return new MailError(code, 'L’autorisation Google a expiré. Reconnecte Gmail.', 409);
  if (code === 'GOOGLE_CLIENT_REJECTED') return new MailError(code, 'Google refuse les identifiants OAuth du Worker Fondateur : ils doivent être identiques à ceux de msdn-membres.', 503);
  return error;
}

async function gmail(accessToken, path, init = {}) {
  const response = await fetch(`${GMAIL}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(20000),
  });
  const data = await response.json().catch(() => ({}));
  if (response.ok) return data;
  const reason = String(data?.error?.errors?.[0]?.reason || data?.error?.status || '');
  if (response.status === 429 || /rateLimit|dailyLimit|quota|RESOURCE_EXHAUSTED/i.test(reason)) throw new MailError('GMAIL_LIMIT', 'Limite d’envoi Gmail atteinte. Réessaie plus tard.', 429);
  if (response.status === 401) throw new MailError('GMAIL_REAUTH_REQUIRED', 'L’autorisation Google a expiré. Reconnecte Gmail.', 409);
  if (response.status === 403) throw new MailError('GMAIL_FORBIDDEN', 'Gmail refuse l’accès. Vérifie que l’API Gmail est activée puis reconnecte le compte.', 409);
  throw new MailError('GMAIL_ERROR', `Gmail a refusé la demande (${response.status}).`, 502);
}

const header = (payload, name) => String(payload?.headers?.find((h) => h.name.toLowerCase() === name)?.value || '');
const address = (value) => {
  const found = /<([^<>]+)>\s*$/.exec(value)?.[1] || value;
  return EMAIL.test(found.trim()) ? found.trim() : '';
};

function findPart(part, mime) {
  if (!part) return '';
  if (part.mimeType === mime && part.body?.data) return Buffer.from(part.body.data, 'base64url').toString('utf8');
  for (const child of part.parts || []) {
    const found = findPart(child, mime);
    if (found) return found;
  }
  return '';
}

export function messageText(payload, snippet = '') {
  const plain = findPart(payload, 'text/plain');
  if (plain) return plain.slice(0, 6000);
  const html = findPart(payload, 'text/html');
  if (!html) return snippet;
  return html.replace(/<(style|script)[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>|<\/(p|div|tr|li)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\n{3,}/g, '\n\n').trim().slice(0, 6000);
}

async function readInbox(accessToken) {
  const list = await gmail(accessToken, '/messages?maxResults=15&labelIds=INBOX');
  return Promise.all((list.messages || []).map(async ({ id }) => {
    const item = await gmail(accessToken, `/messages/${encodeURIComponent(id)}?format=full`);
    return {
      id,
      from: header(item.payload, 'from').slice(0, 200),
      replyTo: address(header(item.payload, 'reply-to') || header(item.payload, 'from')),
      subject: header(item.payload, 'subject').slice(0, 180),
      at: Number(item.internalDate) || 0,
      text: messageText(item.payload, String(item.snippet || '')),
    };
  }));
}

/** Retrouve le fil d'une réponse : message reçu (boîte lue) ou message déjà envoyé depuis MSDN. */
async function threadOf(db, accessToken, canRead, reply) {
  if (!reply) return {};
  if (reply.source === 'inbox' && canRead && MESSAGE_ID.test(String(reply.id || ''))) {
    const item = await gmail(accessToken, `/messages/${reply.id}?format=metadata&metadataHeaders=Message-ID&metadataHeaders=References`);
    return { threadId: item.threadId, inReplyTo: oneLine(header(item.payload, 'message-id'), 500), references: oneLine(header(item.payload, 'references'), 1500) };
  }
  if (reply.source === 'sent' && REQUEST_ID.test(String(reply.id || ''))) {
    const previous = (await db.ref(`${SENT}/${reply.id}`).get()).val();
    if (!previous?.threadId || !previous.messageId) throw new MailError('REPLY_METADATA_MISSING', 'Ce message ne contient pas les références nécessaires pour répondre dans le même fil. Rédige un nouvel e-mail ou réponds depuis la boîte reçue.');
    return { threadId: previous.threadId, inReplyTo: oneLine(previous.messageId, 250), references: oneLine(previous.references, 1500) };
  }
  return {};
}

export default async function handler(req) {
  const guard = methodGuard(req, ['GET', 'POST']);
  if (guard) return guard;
  try {
    const { user, owner } = await requireAccess(req);
    if (!owner || user.uid !== FOUNDER_UID) return json({ ok: false, message: 'Réservé au Fondateur principal.' }, 403, req);
    const db = getDb();

    if (req.method === 'GET') {
      const rows = (await db.ref(SENT).limitToLast(100).get()).val() || {};
      const history = Object.entries(rows).map(([id, row]) => ({ id, to: row.to, subject: row.subject, message: row.message, status: row.status, error: row.error || '', at: row.at })).sort((a, b) => b.at - a.at);
      const result = { ok: true, history, connected: false, inboxEnabled: false, inbox: [], email: '', notice: '' };
      try {
        const { accessToken, sender, scope } = await gmailAccessToken();
        Object.assign(result, { connected: true, email: sender, inboxEnabled: scope.includes('gmail.readonly') });
        if (result.inboxEnabled && new URL(req.url).searchParams.get('inbox') === '1') result.inbox = await readInbox(accessToken);
      } catch (error) {
        result.notice = friendly(error).message;
      }
      return json(result, 200, req);
    }

    const body = await readBody(req);
    const to = String(body.to || '').trim();
    const subject = oneLine(body.subject, 180);
    const message = String(body.message || '').trim();
    const requestId = String(body.requestId || '');
    if (body.confirmed !== true) throw new MailError('CONFIRMATION_REQUIRED', 'Confirme l’envoi avant de continuer.');
    if (!REQUEST_ID.test(requestId)) throw new MailError('REQUEST_INVALID', 'Demande invalide. Actualise la page.');
    if (to.length > 254 || !EMAIL.test(to)) throw new MailError('RECIPIENT_INVALID', 'Saisis une seule adresse e-mail valide.');
    if (!subject) throw new MailError('SUBJECT_REQUIRED', 'Ajoute un objet.');
    if (!message || message.length > 10000) throw new MailError('MESSAGE_INVALID', 'Le message doit contenir 1 à 10 000 caractères.');

    const { accessToken, sender, scope } = await gmailAccessToken();
    const thread = await threadOf(db, accessToken, scope.includes('gmail.readonly'), body.reply);
    const ref = db.ref(`${SENT}/${requestId}`);
    const messageId = `<${requestId}@msdigitalnetwork.site>`;
    const references = [thread.references, thread.inReplyTo].filter(Boolean).join(' ').slice(-1500);
    const claim = await ref.transaction((current) => current === null ? { to, subject, message, messageId, references, status: 'sending', at: Date.now(), by: user.uid } : undefined);
    if (!claim.committed) throw new MailError('DUPLICATE', 'Ce message a déjà été transmis. Vérifie l’historique.', 409);
    try {
      const raw = buildRawMessage({ to, subject, message, sender, messageId, inReplyTo: thread.inReplyTo, references: thread.references });
      const sent = await gmail(accessToken, '/messages/send', { method: 'POST', body: JSON.stringify(thread.threadId ? { raw, threadId: thread.threadId } : { raw }) });
      if (!sent.id) throw new MailError('GMAIL_ERROR', 'Gmail n’a pas confirmé l’envoi.', 502);
      // L'e-mail est parti : un échec d'enregistrement ne doit pas pousser à le renvoyer.
      await ref.update({ status: 'sent', gmailId: String(sent.id), threadId: String(sent.threadId || '') }).catch(() => {});
    } catch (error) {
      const uncertain = !(error instanceof MailError);
      await ref.update({ status: uncertain ? 'uncertain' : 'failed', error: uncertain ? 'Réponse de Gmail non reçue.' : error.message }).catch(() => {});
      if (uncertain) throw new MailError('UNCERTAIN', 'Gmail n’a pas répondu. Vérifie les « Messages envoyés » avant de recommencer.', 502);
      throw error;
    }
    await appendAudit({ uid: user.uid, action: 'mail.send', targetType: 'email', targetId: requestId, details: { subject } }).catch(() => {});
    return json({ ok: true, message: 'E-mail envoyé.' }, 200, req);
  } catch (caught) {
    const error = friendly(caught);
    const status = Number(error?.statusCode) || 500;
    if (status === 500) console.error('mail-center', String(error?.message || '').slice(0, 160));
    return json({ ok: false, code: error?.code || 'ERROR', message: status === 500 ? 'Service e-mail momentanément indisponible.' : error.message }, status, req);
  }
}
