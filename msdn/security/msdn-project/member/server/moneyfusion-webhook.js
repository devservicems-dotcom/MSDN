import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getDatabase } from './_cloudflare-database.js';
import { hitRateLimit } from './_ratelimit.js';
import { moneyfusionStatusUrl, moneyfusionMatchesOrder, moneyfusionStatusDecision, moneyfusionSummary, moneyfusionVerifiedData, moneyfusionGet, moneyfusionTokenIndexPath } from './_moneyfusion.js';

const DB_ROOT = 'msdn/v3';
const MAX_WEBHOOK_BYTES = 8192;
const env = (name) => process.env[name];
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
async function rateLimitKey(req) {
  const ip = String(req.headers.get('cf-connecting-ip') || 'unknown').slice(0, 80);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ip)));
  return [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = env('FIREBASE_SERVICE_ACCOUNT_JSON'), databaseURL = env('FIREBASE_DATABASE_URL');
  if (!raw || !databaseURL) throw new Error('Firebase non configuré');
  return initializeApp({ credential: cert(JSON.parse(raw)), databaseURL });
}

export default async function handler(req) {
  if (req.method !== 'POST') return json({ message: 'Méthode non autorisée.' }, 405);
  const contentLength = Number(req.headers.get('content-length') || 0);
  if (contentLength > MAX_WEBHOOK_BYTES) return json({ ok: false, message: 'Webhook trop volumineux.' }, 413);
  if (!(req.headers.get('content-type') || '').toLowerCase().includes('application/json')) return json({ ok: false, message: 'JSON requis.' }, 415);
  try {
    const rawBody = await req.text();
    if (new TextEncoder().encode(rawBody).byteLength > MAX_WEBHOOK_BYTES) return json({ ok: false, message: 'Webhook trop volumineux.' }, 413);
    let incoming;
    try { incoming = JSON.parse(rawBody); } catch { return json({ ok: false, message: 'JSON invalide.' }, 400); }
    const token = String(incoming?.tokenPay || incoming?.data?.tokenPay || '').trim();
    const event = String(incoming?.event || '').trim().slice(0, 80);
    if (!/^[A-Za-z0-9_-]{6,200}$/.test(token)) return json({ ok: false, message: 'tokenPay manquant.' }, 400);
    const statusUrl = moneyfusionStatusUrl(token);
    const app = adminApp(), db = getDatabase(app);
    const ipKey = await rateLimitKey(req);
    const rate = await hitRateLimit(db, 'moneyfusionWebhookIp', ipKey, { limit: 90, windowMs: 60 * 1000 });
    if (!rate.allowed) return json({ ok: false, message: 'Trop de notifications reçues.' }, 429);
    const verification = await moneyfusionGet(statusUrl);
    const body = await verification.json().catch(() => ({}));
    const verified = moneyfusionVerifiedData(body, { httpOk: verification.ok });
    if (!verified.ok) return json({ ok: false, pending: true, reason: verified.reason, message: 'Vérification MoneyFusion indisponible ; aucune commande n’a été clôturée.' }, 202);
    const data = verified.data;
    // La commande est retrouvée par l'index écrit à l'initiation (jeton → membre/commande ou invité).
    const indexed = (await db.ref(moneyfusionTokenIndexPath(token)).get()).val() || null;
    const candidates = {};
    let guestReference = '';
    if (indexed && /^[A-Za-z0-9_-]{1,128}$/.test(String(indexed.reference || ''))) {
      if (indexed.guest === true) guestReference = String(indexed.reference);
      else if (/^[A-Za-z0-9_-]{1,128}$/.test(String(indexed.uid || ''))) {
        const found = (await db.ref(`${DB_ROOT}/paymentOrders/${indexed.uid}/${indexed.reference}`).get()).val();
        if (found) candidates[indexed.uid] = { [indexed.reference]: found };
      }
    }
    let matched = 0, updated = 0;
    const updates = {};
    if (guestReference) {
      const guest = (await db.ref(`${DB_ROOT}/guestOrders/${guestReference}`).get()).val();
      if (guest && String(guest.moneyfusionToken || '') === token) {
        matched++;
        const base = `${DB_ROOT}/guestOrders/${guestReference}`;
        updates[`${base}/moneyfusionWebhookReceivedAt`] = Date.now();
        updates[`${base}/moneyfusionWebhookEvent`] = event;
        updates[`${base}/moneyfusionStatus`] = String(data.statut || '').slice(0, 40);
        // Comme pour les membres : la livraison passe par guest-status, qui revérifie auprès de MoneyFusion.
        updated++;
      }
    }
    for (const [uid, orders] of Object.entries(candidates)) {
      for (const [reference, order] of Object.entries(orders || {})) {
        const check = moneyfusionMatchesOrder(data, order, reference);
        if (!check.ok) continue;
        matched++;
        const decision = moneyfusionStatusDecision(data.statut);
        const base = `${DB_ROOT}/paymentOrders/${uid}/${reference}`;
        updates[`${base}/moneyfusionWebhookReceivedAt`] = Date.now();
        updates[`${base}/moneyfusionWebhookEvent`] = event;
        updates[`${base}/moneyfusionSummary`] = moneyfusionSummary(data, event);
        updates[`${base}/moneyfusionWebhookVerified`] = true;
        updates[`${base}/moneyfusionStatus`] = String(data.statut || '').slice(0, 40);
        // Le webhook ne crédite jamais seul : la route authentifiée payment-status
        // refait la vérification et exécute le verrou idempotent métier.
        if (decision === 'failed' && order.status === 'pending') updates[`${base}/status`] = 'failed';
        updated++;
      }
    }
    if (Object.keys(updates).length) await db.ref().update(updates);
    return json({ ok: true, received: true, tokenPay: token, event, matched, updated, status: String(data.statut || '') });
  } catch (error) {
    console.error('moneyfusion-webhook', error?.message || 'server_error');
    return json({ ok: false, message: 'Webhook temporairement indisponible.' }, 503);
  }
}
