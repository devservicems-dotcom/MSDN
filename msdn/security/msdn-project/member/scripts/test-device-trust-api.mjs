import assert from 'node:assert/strict';
import { handleDeviceTrust } from '../server/_device-trust-api.js';
import { deriveKey, ROOT } from '../server/_device-trust.js';

function makeDb() {
  const root = {};
  const parts = (p) => p.split('/').filter(Boolean);
  const getNode = (p) => { let n = root; for (const s of parts(p)) { if (!n || typeof n !== 'object') return undefined; n = n[s]; } return n; };
  const setNode = (p, v) => { const s = parts(p); let n = root; for (let i = 0; i < s.length - 1; i++) { if (typeof n[s[i]] !== 'object' || n[s[i]] === null) n[s[i]] = {}; n = n[s[i]]; } if (v == null) delete n[s[s.length - 1]]; else n[s[s.length - 1]] = structuredClone(v); };
  return { root, ref(p) { return {
    async get() { const v = getNode(p); return { val: () => (v === undefined ? null : structuredClone(v)) }; },
    async set(v) { setNode(p, v); }, async remove() { setNode(p, null); },
    async transaction(fn) { const c = getNode(p); const n = fn(c === undefined ? null : structuredClone(c)); if (n === undefined) return { committed: false }; setNode(p, n); return { committed: true }; }
  }; } };
}
const TOKENS = {
  good: { uid: 'membre1', email: 'm@example.com', email_verified: true },
  unverified: { uid: 'membre2', email: 'n@example.com', email_verified: false }
};
const T0 = 1800000000000;
const results = [];
async function step(name, fn) { try { await fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name, String(e.message).split('\n')[0]]); } }

function setup({ enforce = false, now = T0 } = {}) {
  const state = { now, db: makeDb(), mails: [], notices: [] };
  state.deps = {
    verifyIdToken: async (t) => { if (!TOKENS[t]) throw new Error('bad'); return TOKENS[t]; },
    db: state.db, key: deriveKey(Buffer.alloc(32, 9)), now: () => state.now, enforce,
    sendCode: async ({ to, code, deviceLabel }) => { state.mails.push({ to, code, deviceLabel }); },
    notifyRecoveryUse: async (args) => { state.notices.push(args); }
  };
  return state;
}
const req = (method, path, { token = 'good', body, headers = {} } = {}) => new Request('https://msdn-membres.msdigitalnetwork.workers.dev/fn/device-trust' + path, {
  method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), 'content-type': 'application/json', ...headers },
  body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body))
});
const DEV = 'dev_' + 'q'.repeat(40);
const DEV2 = 'dev_' + 'r'.repeat(40);
const call = (s, r) => handleDeviceTrust(r, s.deps);
const j = async (res) => ({ status: res.status, body: await res.json() });

await step('1. Sans jeton : 401', async () => {
  const s = setup();
  const r = await j(await call(s, req('GET', '/status', { token: null })));
  assert.equal(r.status, 401); assert.equal(r.body.code, 'AUTH_REQUIRED');
});
await step('2. Jeton invalide : 401', async () => {
  const s = setup();
  const r = await j(await call(s, req('GET', '/status', { token: 'nope' })));
  assert.equal(r.status, 401); assert.equal(r.body.code, 'SESSION_INVALID');
});
await step('3. Statut : enforce à false par défaut, aucun appareil', async () => {
  const s = setup();
  const r = await j(await call(s, req('GET', '/status')));
  assert.equal(r.status, 200); assert.equal(r.body.enforce, false); assert.equal(r.body.trusted, false); assert.equal(r.body.enrolled, false);
});
await step('4. Adresse non vérifiée : aucun code envoyé', async () => {
  const s = setup();
  const r = await j(await call(s, req('POST', '/challenge', { token: 'unverified', body: { deviceId: DEV } })));
  assert.equal(r.status, 400); assert.equal(r.body.code, 'EMAIL_MISSING'); assert.equal(s.mails.length, 0);
});
await step('5. Demande de code : 200, e-mail avec libellé d’appareil, aucun code dans la réponse', async () => {
  const s = setup();
  const r = await j(await call(s, req('POST', '/challenge', { body: { deviceId: DEV, label: 'Chrome · Android' } })));
  assert.equal(r.status, 200); assert.equal(s.mails.length, 1);
  assert.equal(s.mails[0].deviceLabel, 'Chrome · Android');
  assert.ok(!JSON.stringify(r.body).includes(s.mails[0].code), 'code renvoyé au navigateur');
});
await step('6. Renvoi trop rapide : 429 avec délai', async () => {
  const s = setup();
  await call(s, req('POST', '/challenge', { body: { deviceId: DEV } }));
  const r = await j(await call(s, req('POST', '/challenge', { body: { deviceId: DEV } })));
  assert.equal(r.status, 429); assert.equal(r.body.code, 'COOLDOWN'); assert.ok(r.body.retryAfterMs > 0);
});
await step('7. Code faux : 400 WRONG_CODE ; bon code : 200 avec secret d’appareil unique', async () => {
  const s = setup();
  await call(s, req('POST', '/challenge', { body: { deviceId: DEV } }));
  const code = s.mails[0].code, wrong = code === '000000' ? '111111' : '000000';
  const bad = await j(await call(s, req('POST', '/verify', { body: { deviceId: DEV, code: wrong } })));
  assert.equal(bad.status, 400); assert.equal(bad.body.code, 'WRONG_CODE');
  const good = await j(await call(s, req('POST', '/verify', { body: { deviceId: DEV, code, label: 'Chrome' } })));
  assert.equal(good.status, 200); assert.ok(good.body.deviceSecret.length >= 40);
  assert.ok(!JSON.stringify(s.db.root).includes(good.body.deviceSecret), 'secret stocké en clair');
});
await step('8. Routes protégées sans appareil de confiance : 403 (listing, révocation, récupération)', async () => {
  const s = setup();
  for (const [m, p, b] of [['GET', '/devices'], ['POST', '/revoke', { deviceId: DEV }], ['POST', '/recovery/generate']]) {
    const r = await j(await call(s, req(m, p, { body: b })));
    assert.equal(r.status, 403, p); assert.equal(r.body.code, 'DEVICE_NOT_TRUSTED');
  }
});
async function enrol(s, deviceId) {
  await call(s, req('POST', '/challenge', { body: { deviceId } }));
  const r = await j(await call(s, req('POST', '/verify', { body: { deviceId, code: s.mails.at(-1).code, label: 'Appareil ' + deviceId.slice(4, 6) } })));
  return r.body.deviceSecret;
}
const hdr = (id, secret) => ({ 'x-msdn-device-id': id, 'x-msdn-device-secret': secret });
await step('9. Liste des appareils avec appareil de confiance : sans secret ni hash', async () => {
  const s = setup();
  const secret = await enrol(s, DEV);
  const r = await j(await call(s, req('GET', '/devices', { headers: hdr(DEV, secret) })));
  assert.equal(r.status, 200); assert.equal(r.body.devices.length, 1); assert.equal(r.body.devices[0].current, true);
  const text = JSON.stringify(r.body);
  assert.ok(!text.includes(secret) && !text.includes('secretHash'));
});
await step('10. Révocation de l’appareil courant : ensuite accès refusé', async () => {
  const s = setup();
  const secret = await enrol(s, DEV);
  const r = await j(await call(s, req('POST', '/revoke', { body: { deviceId: DEV }, headers: hdr(DEV, secret) })));
  assert.equal(r.status, 200); assert.equal(r.body.revokedCurrent, true);
  const after = await j(await call(s, req('GET', '/devices', { headers: hdr(DEV, secret) })));
  assert.equal(after.status, 403);
});
await step('11. Codes de récupération : 10 codes affichés une fois, puis utilisables une seule fois avec notification', async () => {
  const s = setup();
  const secret = await enrol(s, DEV);
  const gen = await j(await call(s, req('POST', '/recovery/generate', { headers: hdr(DEV, secret) })));
  assert.equal(gen.status, 200); assert.equal(gen.body.codes.length, 10);
  const code = gen.body.codes[3];
  const use = await j(await call(s, req('POST', '/recovery/use', { body: { code, deviceId: DEV2, label: 'Nouveau' } })));
  assert.equal(use.status, 200); assert.ok(use.body.deviceSecret);
  assert.equal(s.notices.length, 1);
  const again = await j(await call(s, req('POST', '/recovery/use', { body: { code, deviceId: DEV2 } })));
  assert.equal(again.status, 400); assert.equal(again.body.code, 'RECOVERY_INVALID');
});
await step('12. Route inconnue : 404 ; corps trop volumineux : refusé sans traitement', async () => {
  const s = setup();
  assert.equal((await j(await call(s, req('GET', '/inconnue')))).status, 404);
  const big = await j(await call(s, req('POST', '/challenge', { body: 'x'.repeat(5000) })));
  assert.equal(big.status, 400);
  assert.equal(s.mails.length, 0);
});
await step('13. Drapeau enforce positionné : exposé au client, sans bloquer les routes de vérification', async () => {
  const s = setup({ enforce: true });
  const st = await j(await call(s, req('GET', '/status')));
  assert.equal(st.body.enforce, true);
  const c = await j(await call(s, req('POST', '/challenge', { body: { deviceId: DEV } })));
  assert.equal(c.status, 200);
});
await step('14. Erreurs serveur : message générique, aucun détail interne', async () => {
  const s = setup();
  s.deps.db = { ref() { throw new Error('boom secret-interne'); } };
  const r = await j(await call(s, req('GET', '/status')));
  assert.equal(r.status, 500); assert.equal(r.body.code, 'SERVER_ERROR');
  assert.ok(!JSON.stringify(r.body).includes('secret-interne'));
});

const failed = results.filter(r => r[0] === 'FAIL');
for (const [st, n, d] of results) console.log(`${st}  ${n}${d ? '  -> ' + d : ''}`);
console.log(`\n${results.length - failed.length}/${results.length} tests réussis`);
process.exit(failed.length ? 1 : 0);
