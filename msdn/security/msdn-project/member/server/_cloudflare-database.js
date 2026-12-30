/**
 * Firebase Realtime Database REST adapter for Cloudflare Workers.
 * Keeps the small subset of the Firebase Admin Database API used by MSDN.
 * Transactions use RTDB ETags + If-Match so wallet/payment updates remain atomic.
 */
const TOKEN_SCOPE = 'https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/firebase.database';
let cachedAccessToken = '';
let cachedAccessTokenUntil = 0;
let signingKeyPromise;

function base64UrlBytes(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}
function base64UrlJson(value) {
  return base64UrlBytes(new TextEncoder().encode(JSON.stringify(value)));
}
function decodePem(pem) {
  const body = String(pem || '').replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, '');
  if (!body) throw new Error('Clé privée Firebase absente.');
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}
function getServiceAccount() {
  const raw = globalThis.process?.env?.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON manquante.');
  let account;
  try { account = JSON.parse(raw); } catch { throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON invalide.'); }
  if (!account.client_email || !account.private_key || !account.project_id) throw new Error('Compte de service Firebase incomplet.');
  return account;
}
async function getSigningKey(account) {
  if (!signingKeyPromise) {
    signingKeyPromise = crypto.subtle.importKey(
      'pkcs8', decodePem(account.private_key.replace(/\\n/g, '\n')),
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']
    ).catch(error => { signingKeyPromise = null; throw error; });
  }
  return signingKeyPromise;
}
async function signJwt(claims, account) {
  const key = await getSigningKey(account);
  const header = base64UrlJson({ alg: 'RS256', typ: 'JWT' });
  const payload = base64UrlJson(claims);
  const unsigned = `${header}.${payload}`;
  const signature = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned)));
  return `${unsigned}.${base64UrlBytes(signature)}`;
}
async function oauthAccessToken(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedAccessToken && cachedAccessTokenUntil > now + 60_000) return cachedAccessToken;
  const account = getServiceAccount();
  const issuedAt = Math.floor(now / 1000);
  const assertion = await signJwt({
    iss: account.client_email,
    scope: TOKEN_SCOPE,
    aud: account.token_uri || 'https://oauth2.googleapis.com/token',
    iat: issuedAt,
    exp: issuedAt + 3600
  }, account);
  const response = await fetch(account.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) throw new Error(`Google OAuth indisponible (${response.status}): ${data.error_description || data.error || 'jeton non reçu'}`);
  cachedAccessToken = data.access_token;
  cachedAccessTokenUntil = now + Math.max(60, Number(data.expires_in) || 3600) * 1000;
  return cachedAccessToken;
}
function databaseBaseUrl(app) {
  const configured = app?.options?.databaseURL || globalThis.process?.env?.FIREBASE_DATABASE_URL;
  if (!configured) throw new Error('FIREBASE_DATABASE_URL manquante.');
  const url = new URL(String(configured));
  if (url.protocol !== 'https:' || !/(firebaseio\.com|firebasedatabase\.app)$/i.test(url.hostname)) {
    throw new Error('FIREBASE_DATABASE_URL doit être une URL HTTPS Realtime Database valide.');
  }
  return url.toString().replace(/\/+$/, '');
}
function encodePath(path) {
  return String(path || '').split('/').filter(Boolean).map(part => encodeURIComponent(part)).join('/');
}
function makeUrl(base, path, params = {}) {
  const encoded = encodePath(path);
  const url = new URL(`${base}/${encoded ? `${encoded}.json` : '.json'}`);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
  }
  return url;
}
function normalizeFirebaseError(data, status) {
  const message = typeof data?.error === 'string' ? data.error : `Firebase Realtime Database HTTP ${status}`;
  const error = new Error(message);
  error.code = `database/${String(message).toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  error.status = status;
  return error;
}

class DataSnapshot {
  constructor(ref, value) { this.ref = ref; this.key = ref.key; this._value = value === undefined ? null : value; }
  exists() { return this._value !== null; }
  val() { return this._value; }
  exportVal() { return this._value; }
  hasChildren() { return !!this._value && typeof this._value === 'object' && Object.keys(this._value).length > 0; }
  numChildren() { return this._value && typeof this._value === 'object' ? Object.keys(this._value).length : 0; }
  forEach(callback) {
    if (!this._value || typeof this._value !== 'object') return false;
    for (const key of Object.keys(this._value)) if (callback(new DataSnapshot(this.ref.child(key), this._value[key])) === true) return true;
    return false;
  }
}

class DatabaseQuery {
  constructor(db, path, query = {}) { this.db = db; this.path = path; this.query = query; }
  _with(key, value) { return new DatabaseQuery(this.db, this.path, { ...this.query, [key]: value }); }
  orderByChild(value) { return this._with('orderBy', JSON.stringify(String(value))); }
  orderByKey() { return this._with('orderBy', '"$key"'); }
  orderByValue() { return this._with('orderBy', '"$value"'); }
  orderByPriority() { return this._with('orderBy', '"$priority"'); }
  equalTo(value, key) {
    // Firebase Admin/SDK models equalTo as an inclusive startAt + endAt range.
    // This preserves the optional key tie-breaker in RTDB REST's documented syntax.
    return this._with('startAt', JSON.stringify(value))._with('endAt', JSON.stringify(value))._optionalKey(key);
  }
  startAt(value, key) { return this._with('startAt', JSON.stringify(value))._optionalKey(key); }
  endAt(value, key) { return this._with('endAt', JSON.stringify(value))._optionalKey(key); }
  _optionalKey(key) { return key === undefined ? this : this._with('queryKey', JSON.stringify(key)); }
  limitToFirst(value) { return this._with('limitToFirst', Math.max(0, Number(value) || 0)); }
  limitToLast(value) { return this._with('limitToLast', Math.max(0, Number(value) || 0)); }
  async get() { return this.once('value'); }
  async once(eventType) {
    if (eventType !== 'value') throw new Error(`Événement Realtime Database non pris en charge : ${eventType}`);
    const params = { ...this.query };
    delete params.queryKey;
    if ((params.limitToFirst !== undefined || params.limitToLast !== undefined) && params.orderBy === undefined) params.orderBy = '"$key"';
    if (this.query.queryKey !== undefined) {
      // RTDB REST encodes an optional child key as a second comma-separated JSON value.
      // Firebase SDK applies equalTo as matching startAt + endAt bounds.
      if (params.startAt !== undefined) params.startAt = `${params.startAt},${this.query.queryKey}`;
      if (params.endAt !== undefined) params.endAt = `${params.endAt},${this.query.queryKey}`;
    }
    const value = await this.db._request('GET', this.path, { params });
    return new DataSnapshot(new DatabaseReference(this.db, this.path), value.data);
  }
}

class DatabaseReference extends DatabaseQuery {
  constructor(db, path) { super(db, path, {}); }
  get key() { const parts = this.path.split('/').filter(Boolean); return parts.length ? parts[parts.length - 1] : null; }
  get parent() { const parts = this.path.split('/').filter(Boolean); return parts.length ? new DatabaseReference(this.db, parts.slice(0, -1).join('/')) : null; }
  get root() { return new DatabaseReference(this.db, ''); }
  child(path) { return new DatabaseReference(this.db, [this.path, String(path || '')].filter(Boolean).join('/')); }
  toString() { return `${this.db.base}/${encodePath(this.path)}`; }
  async set(value) { await this.db._request(value === null ? 'DELETE' : 'PUT', this.path, { body: value }); }
  async update(values) {
    if (!values || typeof values !== 'object' || Array.isArray(values)) throw new Error('update() attend un objet.');
    await this.db._request('PATCH', this.path, { body: values });
  }
  async remove() { await this.db._request('DELETE', this.path); }
  push(value) {
    const ref = this.child(makePushId());
    if (arguments.length) {
      const writePromise = ref.set(value);
      Object.defineProperty(ref, 'then', { value: (resolve, reject) => writePromise.then(resolve, reject), configurable: true });
      Object.defineProperty(ref, 'catch', { value: (reject) => writePromise.catch(reject), configurable: true });
      Object.defineProperty(ref, 'finally', { value: (fn) => writePromise.finally(fn), configurable: true });
    }
    return ref;
  }
  async transaction(updateFn, applyLocally = false) {
    if (typeof updateFn !== 'function') throw new TypeError('transaction() attend une fonction.');
    for (let attempt = 0; attempt < 25; attempt++) {
      const read = await this.db._request('GET', this.path, { etag: true });
      const current = read.data === undefined ? null : read.data;
      if (!read.etag) throw new Error('Firebase n’a pas fourni de verrou ETag ; transaction annulée par sécurité.');
      const next = updateFn(current);
      if (next === undefined) return { committed: false, snapshot: new DataSnapshot(this, current) };
      const response = await this.db._request('PUT', this.path, { body: next, ifMatch: read.etag, allowPreconditionFailure: true });
      if (response.preconditionFailed) continue;
      return { committed: true, snapshot: new DataSnapshot(this, response.data), toJSON: () => ({ committed: true }) };
    }
    throw new Error('Transaction Firebase interrompue après trop de conflits concurrents.');
  }
}

function makePushId() {
  const alphabet = '-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz';
  let now = Date.now();
  const time = new Array(8);
  for (let i = 7; i >= 0; i--) { time[i] = alphabet.charAt(now % 64); now = Math.floor(now / 64); }
  const random = crypto.getRandomValues(new Uint8Array(12));
  return time.join('') + Array.from(random, value => alphabet.charAt(value % 64)).join('');
}

class RealtimeDatabase {
  constructor(app) { this.base = databaseBaseUrl(app); }
  ref(path = '') { return new DatabaseReference(this, String(path || '').replace(/^\/+|\/+$/g, '')); }
  async _request(method, path, options = {}, retry = true) {
    const url = makeUrl(this.base, path, options.params);
    const accessToken = await oauthAccessToken();
    const headers = { accept: 'application/json', authorization: `Bearer ${accessToken}` };
    if (options.body !== undefined) headers['content-type'] = 'application/json';
    if (options.etag) headers['X-Firebase-ETag'] = 'true';
    if (options.ifMatch) headers['if-match'] = options.ifMatch;
    let response;
    try {
      response = await fetch(url, { method, headers, body: options.body === undefined ? undefined : JSON.stringify(options.body), signal: AbortSignal.timeout(12000) });
    } catch (error) { throw new Error(`Connexion Realtime Database impossible : ${error?.message || 'erreur réseau'}`); }
    if (response.status === 401 && retry) {
      cachedAccessToken = ''; cachedAccessTokenUntil = 0;
      return this._request(method, path, options, false);
    }
    if (response.status === 412 && options.allowPreconditionFailure) return { preconditionFailed: true };
    const text = await response.text();
    let data = null;
    if (text) { try { data = JSON.parse(text); } catch { data = text; } }
    if (!response.ok) throw normalizeFirebaseError(data, response.status);
    return { data, etag: response.headers.get('ETag') || response.headers.get('etag') || null };
  }
}

const databaseCache = new WeakMap();
const defaultApp = { options: {} };
export function getDatabase(app = defaultApp) {
  if (!app || typeof app !== 'object') throw new Error('Application Firebase invalide.');
  if (app === defaultApp && !app.options.databaseURL) {
    app.options.databaseURL = globalThis.process?.env?.FIREBASE_DATABASE_URL || '';
  }
  let database = databaseCache.get(app);
  if (!database) { database = new RealtimeDatabase(app); databaseCache.set(app, database); }
  return database;
}

export const ServerValue = Object.freeze({
  TIMESTAMP: Object.freeze({ '.sv': 'timestamp' }),
  increment: amount => Object.freeze({ '.sv': { increment: Number(amount) || 0 } })
});

export const __databaseAdapter = Object.freeze({ DataSnapshot, DatabaseQuery, DatabaseReference, makePushId, makeUrl });
