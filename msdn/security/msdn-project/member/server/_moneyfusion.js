const env = (name) => String(process.env[name] || '').trim();

export const MONEYFUSION_STATUS_URL = 'https://pay.moneyfusion.net/paiementNotif/';
const MONEYFUSION_HOSTS = new Set(['pay.moneyfusion.net', 'payin.moneyfusion.net', 'www.pay.moneyfusion.net']);

function safeMoneyFusionUrl(value) {
  try {
    const url = new URL(String(value || ''));
    return url.protocol === 'https:' && !url.username && !url.password && (!url.port || url.port === '443') && MONEYFUSION_HOSTS.has(url.hostname.toLowerCase());
  } catch { return false; }
}

// Pas de point marchand par défaut : la clé/URL fournie par le compte MSDN doit être configurée dans Cloudflare.
export function moneyfusionApiUrl() {
  const value = env('MONEYFUSION_API_URL');
  return safeMoneyFusionUrl(value) ? new URL(value).href : '';
}

export function moneyfusionEnabled() {
  return Boolean(moneyfusionApiUrl());
}

export function moneyfusionReturnUrl(origin, reference) {
  return new URL(`/utilisateur/paiement?reference=${encodeURIComponent(reference)}&provider=moneyfusion`, origin).href;
}

export function moneyfusionWebhookUrl(origin) {
  return new URL('/fn/moneyfusion-webhook', origin).href;
}

// Libellé ASCII simple (comme le Worker moneyfusion-test) : pas de caractères spéciaux dans la clé d'article.
export function moneyfusionArticleLabel(value) {
  const clean = String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9 _-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
  return clean || 'Paiement MSDN';
}

export function moneyfusionPayload({ amount, article, userId, orderId, phone, name, returnUrl, webhookUrl }) {
  return {
    totalPrice: amount,
    article: [{ [moneyfusionArticleLabel(article)]: amount }],
    personal_Info: [{ userId: String(userId).slice(0, 160), orderId: String(orderId).slice(0, 180) }],
    numeroSend: String(phone || '').trim(),
    nomclient: String(name || '').trim().slice(0, 120),
    return_url: returnUrl,
    webhook_url: webhookUrl,
  };
}

export function moneyfusionResponse(value) {
  const response = value && typeof value === 'object' ? value : {};
  const data = response.data && typeof response.data === 'object' ? response.data : {};
  const status = String(data.statut || '').trim().toLowerCase();
  const token = String(data.tokenPay || response.token || '').trim();
  return { response, data, token, status };
}


// Les liens réels MoneyFusion ont la forme /<boutique>/<jeton>/pay/<libellé> : on accepte tout chemin contenant un segment pay ou payment.
export function moneyfusionRedirectAllowed(value) {
  try {
    const url = new URL(String(value || ''));
    const host = url.hostname.toLowerCase();
    return url.protocol === 'https:' && !url.username && !url.password && ['payin.moneyfusion.net','pay.moneyfusion.net','www.pay.moneyfusion.net'].includes(host) && /(^|\/)(pay|payment)\//i.test(url.pathname);
  } catch { return false; }
}

// Normalise le libellé final du lien, comme le Worker moneyfusion-test (encodage exact des caractères spéciaux).
export function moneyfusionExactUrl(value) {
  try {
    const payment = new URL(String(value || ''));
    if (payment.protocol !== 'https:') return '';
    const parts = payment.pathname.split('/');
    const label = decodeURIComponent(parts.pop() || '');
    parts.push(encodeURIComponent(label).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase()));
    return payment.origin + parts.join('/') + payment.search + payment.hash;
  } catch { return ''; }
}

export function moneyfusionHostAllowed(value) {
  return safeMoneyFusionUrl(value);
}

// GET de vérification : chaque destination est validée AVANT d'émettre la requête suivante.
// Cela évite de divulguer le tokenPay à un hôte tiers via une redirection automatique.
export async function moneyfusionGet(url, { timeoutMs = 15000 } = {}) {
  let target = String(url || '');
  if (!moneyfusionHostAllowed(target)) throw new Error('moneyfusion_url_refused');
  for (let hop = 0; hop < 3; hop++) {
    const res = await fetch(target, { method: 'GET', redirect: 'manual', headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
    if (![301, 302, 303, 307, 308].includes(res.status)) return res;
    if (hop === 2) throw new Error('moneyfusion_redirect_loop');
    const location = res.headers.get('location');
    if (!location) throw new Error('moneyfusion_redirect_missing_location');
    let next;
    try { next = new URL(location, target).href; } catch { throw new Error('moneyfusion_redirect_refused'); }
    if (!moneyfusionHostAllowed(next)) throw new Error('moneyfusion_redirect_refused');
    target = next;
  }
  throw new Error('moneyfusion_redirect_loop');
}

// POST d'initiation : redirections manuelles, même corps, destinations HTTPS MoneyFusion autorisées uniquement.
export async function moneyfusionPost(url, body, { timeoutMs = 30000 } = {}) {
  let target = String(url || '');
  if (!moneyfusionHostAllowed(target)) throw new Error('moneyfusion_url_refused');
  for (let hop = 0; hop < 3; hop++) {
    const res = await fetch(target, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
    if (![301, 302, 303, 307, 308].includes(res.status)) return res;
    if (hop === 2) throw new Error('moneyfusion_redirect_loop');
    const location = res.headers.get('location');
    if (!location) throw new Error('moneyfusion_redirect_missing_location');
    let next;
    try { next = new URL(location, target).href; } catch { throw new Error('moneyfusion_redirect_refused'); }
    if (!moneyfusionHostAllowed(next)) throw new Error('moneyfusion_redirect_refused');
    target = next;
  }
  throw new Error('moneyfusion_redirect_loop');
}

export function moneyfusionStatusUrl(token) {
  const clean = String(token || '').trim();
  if (!/^[A-Za-z0-9_-]{6,200}$/.test(clean)) return '';
  return MONEYFUSION_STATUS_URL + encodeURIComponent(clean);
}

export function moneyfusionVerifiedData(response, { httpOk = true } = {}) {
  if (!httpOk || !response || typeof response !== 'object' || Array.isArray(response) || response.statut !== true) {
    return { ok: false, reason: 'provider_unavailable', data: null };
  }
  const data = response.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, reason: 'provider_data_missing', data: null };
  }
  return { ok: true, reason: '', data };
}

export function moneyfusionStatusDecision(status) {
  const value = String(status || '').trim().toLowerCase();
  if (value === 'paid') return 'success';
  if (value === 'failure' || value === 'no paid' || value === 'cancelled' || value === 'canceled') return 'failed';
  return 'pending';
}

// Index jeton → commande, écrit à l'initiation. Le webhook ne reçoit que le jeton :
// sans cet index il ne retrouvait aucune commande (les jetons sont rangés sous chaque membre).
export const MONEYFUSION_TOKEN_INDEX = 'msdn/v3/moneyfusionTokenIndex';
export function moneyfusionTokenIndexPath(token) {
  const value = String(token || '').trim();
  return /^[A-Za-z0-9_-]{6,200}$/.test(value) ? `${MONEYFUSION_TOKEN_INDEX}/${value}` : '';
}

export function moneyfusionMatchesOrder(data, order, reference) {
  // Le jeton utilisé pour appeler paiementNotif est déjà celui de la commande
  // stockée côté MSDN. Certaines réponses MoneyFusion ne répètent pas tokenPay
  // ni personal_Info : ces champs sont contrôlés lorsqu’ils sont présents, mais
  // leur absence ne bloque pas une confirmation dont le montant est exact.
  const expectedToken = String(order?.moneyfusionToken || '').trim();
  const returnedToken = String(data?.tokenPay || '').trim();
  if (!expectedToken || (returnedToken && returnedToken !== expectedToken)) return { ok: false, reason: 'token_mismatch' };
  const expected = Number(order?.chargedAmount || order?.amount || 0);
  const rawAmount = data?.Montant;
  const actual = Number(rawAmount);
  const status = String(data?.statut || '').trim().toLowerCase();
  // L’endpoint MoneyFusion peut répondre pending sans encore fournir le montant.
  // Cela doit rester en attente, pas être présenté comme un montant reçu égal à zéro.
  if ((!Number.isSafeInteger(actual) || actual <= 0) && status === 'pending') return { ok: false, reason: 'amount_unavailable', expected, actual: null };
  if (!Number.isSafeInteger(expected) || expected <= 0 || !Number.isSafeInteger(actual) || actual !== expected) return { ok: false, reason: 'amount_mismatch', expected, actual };
  // Le jeton est propre à cette commande : s'il correspond et que le montant est exact, la confirmation est sans ambiguïté.
  // personal_Info peut être renvoyé sous une autre forme par MoneyFusion : on le signale sans bloquer.
  const personal = Array.isArray(data?.personal_Info) ? data.personal_Info : (data?.personal_Info && typeof data.personal_Info === 'object' ? [data.personal_Info] : []);
  const info = personal.find((item) => item && typeof item === 'object') || null;
  const personalNote = [];
  if (info?.orderId && String(info.orderId) !== String(reference)) personalNote.push('order_id_differs');
  if (info?.userId && String(info.userId) !== String(order?.userUid || order?.uid)) personalNote.push('user_id_differs');
  return { ok: true, personalNote: personalNote.join(',') };
}

export function moneyfusionSummary(data, event = '') {
  return {
    provider: 'moneyfusion',
    tokenPay: String(data?.tokenPay || '').slice(0, 200),
    statut: String(data?.statut || '').slice(0, 40),
    numeroTransaction: String(data?.numeroTransaction || '').slice(0, 160),
    montant: Number.isFinite(Number(data?.Montant)) ? Number(data.Montant) : null,
    frais: Number(data?.frais) || 0,
    moyen: String(data?.moyen || '').slice(0, 80),
    createdAt: String(data?.createdAt || '').slice(0, 80),
    event: String(event || '').slice(0, 80),
    checkedAt: Date.now(),
  };
}
