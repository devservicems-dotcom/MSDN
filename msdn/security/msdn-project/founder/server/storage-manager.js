// Proxy d'administration du stockage MSDN. L'identité Firebase est vérifiée
// et seul le UID du Fondateur principal peut atteindre le jeton administrateur.
import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FOUNDER_UID } from './_team.js';

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
});

function firebaseApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error('Firebase Admin non configuré.');
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL });
}

export default async function handler(request) {
  if (!['GET', 'POST'].includes(request.method)) return json({ ok: false, message: 'Méthode non autorisée.' }, 405);
  try {
    const authorization = request.headers.get('authorization') || '';
    const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1] || '';
    if (!token) return json({ ok: false, message: 'Connexion requise.' }, 401);
    const identity = await getAuth(firebaseApp()).verifyIdToken(token, true);
    if (identity.uid !== FOUNDER_UID) return json({ ok: false, message: 'Action réservée au Fondateur principal.' }, 403);

    const adminToken = String(process.env.MSDN_STORAGE_ADMIN_TOKEN || '').trim();
    if (adminToken.length < 32) return json({ ok: false, code: 'STORAGE_ADMIN_SECRET_MISSING', message: 'Le jeton administrateur MSDN Storage n’est pas encore provisionné sur le Worker Fondateur.' }, 503);
    const base = String(process.env.MSDN_STORAGE_API_URL || 'https://storage.msdigitalnetwork.site').replace(/\/+$/, '');
    let path = '/v1/manager/summary';
    if (request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const action = String(body?.action || '');
      const allowed = { verify: '/v1/manager/verify', repair: '/v1/manager/repair-references', retry: '/v1/manager/retry' };
      if (!Object.prototype.hasOwnProperty.call(allowed, action)) return json({ ok: false, message: 'Action de stockage inconnue.' }, 400);
      path = allowed[action];
    }
    const upstream = await fetch(base + path, {
      method: request.method,
      headers: { authorization: `Bearer ${adminToken}`, accept: 'application/json' },
      signal: AbortSignal.timeout(20000)
    });
    const payload = await upstream.json().catch(() => null);
    if (!upstream.ok || !payload) return json({ ok: false, message: `Gestion du stockage indisponible (${upstream.status}).` }, upstream.status || 502);
    return json({ ok: true, data: payload });
  } catch (error) {
    console.error('MSDN storage manager', error instanceof Error ? error.message : error);
    return json({ ok: false, message: 'La supervision du stockage est temporairement indisponible.' }, 500);
  }
}
