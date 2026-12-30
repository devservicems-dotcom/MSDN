import { getDb, json, methodGuard, requireAccess } from './founder/_shared.mjs';
import { FOUNDER_UID } from './_totp.js';

const TOKEN_PATH = 'msdn/v3/private/mail/google';
const MEMBER_ORIGIN = 'https://msdn-membres.msdigitalnetwork.workers.dev';
const START_PATH = '/fn/gmail-oauth/start';
const REVOKE_PATH = '/fn/gmail-oauth/revoke';

// Appel du Worker Membres : liaison de service « MEMBER » en priorité (pas de boucle workers.dev),
// URL publique seulement si la liaison n'est pas présente.
async function callMemberStart(env, token, inbox = false, path = START_PATH) {
  const request = new Request(`${MEMBER_ORIGIN}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ inbox }),
    redirect: 'manual',
    signal: AbortSignal.timeout(12000)
  });
  const binding = env?.MEMBER;
  if (binding && typeof binding.fetch === 'function') return { viaBinding: true, response: await binding.fetch(request) };
  return { viaBinding: false, response: await fetch(request) };
}

async function readMemberReply(response) {
  const text = await response.text().catch(() => '');
  try { return { data: JSON.parse(text), text }; } catch { return { data: null, text }; }
}

export default async function handler(req, env = {}) {
  const guard = methodGuard(req, ['GET', 'POST']);
  if (guard) return guard;
  try {
    const { user, owner } = await requireAccess(req);
    if (!owner || user.uid !== FOUNDER_UID) return json({ ok: false, message: 'Seul le Fondateur principal peut connecter Gmail.' }, 403, req);
    if (req.method === 'GET') {
      const record = (await getDb().ref(TOKEN_PATH).get()).val();
      return json({ ok: true, connected: record?.provider === 'gmail' && !!record?.refreshToken, email: record?.provider === 'gmail' ? String(record.email || '') : '', connectedAt: Number(record?.connectedAt) || null }, 200, req);
    }
    const body = await req.json().catch(() => ({}));
    if (!['connect', 'disconnect'].includes(body.action)) return json({ ok: false, message: 'Action Gmail invalide.' }, 400, req);
    const token = String(req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!token) return json({ ok: false, message: 'Session invalide. Reconnecte-toi.' }, 401, req);

    let call;
    try {
      call = await callMemberStart(env, token, body.action === 'connect' && body.inbox === true, body.action === 'disconnect' ? REVOKE_PATH : START_PATH);
    } catch (error) {
      console.error('gmail-mail: appel Membres impossible', String(error?.name || ''), String(error?.message || '').slice(0, 120));
      return json({ ok: false, message: 'Le Worker Membres ne répond pas (délai dépassé ou liaison indisponible). Réessaie dans un instant.' }, 502, req);
    }
    const { viaBinding, response: upstream } = call;
    const { data, text } = await readMemberReply(upstream);
    const route = viaBinding ? 'liaison MEMBER' : 'URL publique';
    if (data === null) {
      console.error('gmail-mail: réponse Membres non JSON', upstream.status, route, text.slice(0, 60).replace(/\s+/g, ' '));
      return json({ ok: false, message: `Le Worker Membres a répondu sans JSON (HTTP ${upstream.status}, ${route}). Vérifie que msdn-membres est déployé et que la liaison MEMBER est présente sur msdn-fondateur.` }, 502, req);
    }
    if (body.action === 'disconnect') {
      if (!upstream.ok || data.ok !== true) return json({ ok: false, message: data.message || 'Impossible de révoquer la connexion Gmail.' }, upstream.status >= 400 ? upstream.status : 502, req);
      return json({ ok: true, message: data.message || 'Gmail a été déconnecté et son autorisation révoquée.' }, 200, req);
    }
    if (!upstream.ok || !data.authorizationUrl) {
      return json({ ok: false, message: data.message || 'Impossible de démarrer la connexion Google.' }, upstream.status >= 400 ? upstream.status : 502, req);
    }
    if (!/^https:\/\/accounts\.google\.com\//.test(String(data.authorizationUrl))) {
      return json({ ok: false, message: 'Réponse de connexion Google invalide.' }, 502, req);
    }
    return json({ ok: true, authorizationUrl: data.authorizationUrl }, 200, req);
  } catch (error) {
    const status = Number(error?.statusCode) || 500;
    return json({ ok: false, message: status === 401 ? 'Session invalide. Reconnecte-toi.' : status === 403 ? 'Accès réservé au Fondateur principal.' : 'État Gmail indisponible.' }, status, req);
  }
}
