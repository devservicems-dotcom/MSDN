import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { generateKeyPairSync, createPublicKey, verify as verifySignature, webcrypto } from 'node:crypto';
import { getDatabase, ServerValue } from '../server/_cloudflare-database.js';

globalThis.crypto ||= webcrypto;
// Garde-fou : aucun backend ne doit retomber sur l'implémentation Admin RTDB Node.
function scanServer(dir) {
  const matches = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) matches.push(...scanServer(full));
    else if (/\.(?:js|mjs)$/.test(entry.name)) {
      const source = readFileSync(full, 'utf8');
      if (source.includes('firebase-admin/database')) matches.push(full);
    }
  }
  return matches;
}
assert.deepEqual(scanServer(new URL('../server/', import.meta.url).pathname), [], 'Tous les accès RTDB serveur doivent utiliser l’adaptateur Workers.');
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' });
const publicKey = createPublicKey(privateKey);
process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({
  project_id: 'ms-digital-network',
  client_email: 'worker-test@ms-digital-network.iam.gserviceaccount.com',
  private_key: privatePem,
  token_uri: 'https://oauth2.googleapis.com/token'
});
process.env.FIREBASE_DATABASE_URL = 'https://ms-digital-network-default-rtdb.firebaseio.com';

const store = {};
const etags = new Map();
const pathParts = path => String(path || '').split('/').filter(Boolean);
const getAt = path => pathParts(path).reduce((node, key) => node && typeof node === 'object' ? node[key] : null, store) ?? null;
const setAt = (path, value) => { const parts = pathParts(path); let node = store; for (const key of parts.slice(0, -1)) node = node[key] ||= {}; if (!parts.length) return; if (value === null) delete node[parts.at(-1)]; else node[parts.at(-1)] = value; };
const clone = value => value === undefined ? null : structuredClone(value);
let oauthCalls = 0;
let requestCalls = 0;
let forceOneTransactionConflict = true;
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input));
  if (url.hostname === 'oauth2.googleapis.com') {
    oauthCalls++;
    const form = new URLSearchParams(init.body);
    const assertion = form.get('assertion');
    const [jwtHeader, jwtPayload, jwtSignature] = assertion.split('.');
    const unsigned = `${jwtHeader}.${jwtPayload}`;
    assert.equal(JSON.parse(Buffer.from(jwtHeader, 'base64url').toString()).alg, 'RS256');
    assert.equal(JSON.parse(Buffer.from(jwtPayload, 'base64url').toString()).scope, 'https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/firebase.database');
    assert.equal(verifySignature('RSA-SHA256', Buffer.from(unsigned), publicKey, Buffer.from(jwtSignature, 'base64url')), true, 'Le JWT de compte de service doit être signé correctement.');
    return new Response(JSON.stringify({ access_token: 'mock-access-token', expires_in: 3600 }), { status: 200 });
  }
  requestCalls++;
  assert.equal(new Headers(init.headers || {}).get('authorization'), 'Bearer mock-access-token');
  assert.equal(url.searchParams.has('access_token'), false, 'Le jeton ne doit pas apparaître dans l’URL.');
  assert.ok(url.pathname.endsWith('.json'), `URL RTDB incorrecte : ${url.pathname}`);
  const path = decodeURIComponent(url.pathname.replace(/^\//, '').replace(/\.json$/, ''));
  const method = init.method || 'GET';
  const headers = new Headers(init.headers || {});
  const currentEtag = etags.get(path) || '"0"';
  if (method === 'GET') {
    const value = clone(getAt(path));
    if (url.searchParams.has('limitToLast')) assert.ok(url.searchParams.has('orderBy'), 'limitToLast doit transmettre un ordre explicite.');
    if (url.searchParams.has('startAt') || url.searchParams.has('endAt')) {
      assert.equal(url.searchParams.get('startAt'), '"active","test-key"');
      assert.equal(url.searchParams.get('endAt'), '"active","test-key"');
    }
    return new Response(JSON.stringify(value), { status: 200, headers: headers.has('X-Firebase-ETag') ? { ETag: currentEtag } : {} });
  }
  if (method === 'PUT') {
    if (path === 'msdn/v3/users/test-user/balance' && headers.has('if-match') && forceOneTransactionConflict) {
      forceOneTransactionConflict = false;
      setAt(path, Number(getAt(path) || 0) + 100);
      etags.set(path, '"1"');
      return new Response(JSON.stringify({ error: 'precondition failed' }), { status: 412 });
    }
    if (headers.has('if-match') && headers.get('if-match') !== currentEtag) return new Response(JSON.stringify({ error: 'precondition failed' }), { status: 412 });
    const value = init.body === undefined ? null : JSON.parse(init.body);
    setAt(path, value);
    etags.set(path, `\"${Number(currentEtag.replace(/\D/g, '') || 0) + 1}\"`);
    return new Response(JSON.stringify(value), { status: 200 });
  }
  if (method === 'DELETE') { setAt(path, null); etags.set(path, '"deleted"'); return new Response('null', { status: 200 }); }
  if (method === 'PATCH') {
    const patch = JSON.parse(init.body || '{}');
    for (const [relativePath, value] of Object.entries(patch)) setAt([path, relativePath].filter(Boolean).join('/'), value);
    etags.set(path, `\"${Number(currentEtag.replace(/\D/g, '') || 0) + 1}\"`);
    return new Response(JSON.stringify(getAt(path)), { status: 200 });
  }
  throw new Error(`Méthode non prévue dans le test : ${method}`);
};

const app = { options: { databaseURL: process.env.FIREBASE_DATABASE_URL } };
const db = getDatabase(app);
await db.ref('msdn/v3/users/test-user').set({ balance: 1000, taskBalance: 300 });
const first = await db.ref('msdn/v3/users/test-user').get();
assert.equal(first.val().balance, 1000);
assert.equal(first.exists(), true);
const tx = await db.ref('msdn/v3/users/test-user/balance').transaction(value => Number(value || 0) + 250);
assert.equal(tx.committed, true);
assert.equal(tx.snapshot.val(), 1350, 'La transaction doit relire la valeur après un conflit ETag.');
const after = await db.ref('msdn/v3/users/test-user').get();
assert.equal(after.val().balance, 1350);
await db.ref('msdn/v3/users').orderByChild('balance').limitToLast(4).get();
await db.ref('msdn/v3/users').orderByChild('status').equalTo('active', 'test-key').get();
await db.ref('msdn/v3').update({ 'wallet/test/balance': ServerValue.increment(5), 'wallet/test/status': 'ok' });
const pushed = db.ref('msdn/v3/audit').push();
assert.match(pushed.key, /^[A-Za-z0-9_-]{20}$/);
assert.equal(oauthCalls, 1, 'Le jeton OAuth doit être réutilisé dans le même isolate.');
assert.ok(requestCalls >= 5, 'Les opérations REST attendues doivent être exécutées.');
// Le helper accepte une application explicite ; l’URL est lue au moment de l’appel.
const defaultDb = getDatabase();
await defaultDb.ref('health/default-app').set({ ok: true });
assert.equal(getAt('health/default-app').ok, true);
// Vérifie aussi le format atomique d’incrément utilisé par le code Paiements.
await db.ref('msdn/v3').update({ 'wallet/test/increment': ServerValue.increment(7) });
assert.deepEqual(getAt('msdn/v3/wallet/test/increment'), { '.sv': { increment: 7 } });
console.log('Test adaptateur Cloudflare RTDB OK : JWT OAuth RS256 validé, REST, lecture/écriture imbriquée, requêtes ordonnées, reprise après conflit ETag, update multi-chemins et push ID.');
