import assert from 'node:assert/strict';
import * as T from '../server/_device-trust.js';
import { buildDeviceCodeEmail } from '../server/_device-mail.js';

// Base arborescente en mémoire (même sémantique de chemins que RTDB ; transactions atomiques par appel).
function makeDb() {
  const root = {};
  const parts = (p) => p.split('/').filter(Boolean);
  const getNode = (p) => { let n = root; for (const s of parts(p)) { if (!n || typeof n !== 'object') return undefined; n = n[s]; } return n; };
  const setNode = (p, v) => {
    const s = parts(p); let n = root;
    for (let i = 0; i < s.length - 1; i++) { if (typeof n[s[i]] !== 'object' || n[s[i]] === null) n[s[i]] = {}; n = n[s[i]]; }
    if (v === null || v === undefined) delete n[s[s.length - 1]]; else n[s[s.length - 1]] = structuredClone(v);
  };
  return {
    root,
    ref(p) {
      return {
        async get() { const v = getNode(p); return { val: () => (v === undefined ? null : structuredClone(v)) }; },
        async set(v) { setNode(p, v); },
        async remove() { setNode(p, null); },
        async transaction(fn) {
          const cur = getNode(p);
          const next = fn(cur === undefined ? null : structuredClone(cur));
          if (next === undefined) return { committed: false };
          setNode(p, next); return { committed: true };
        }
      };
    }
  };
}
const KEY = T.deriveKey(Buffer.alloc(32, 7));
const T0 = 1800000000000;
const UID = 'membreTest123';
const DEV = 'dev_' + 'a'.repeat(40);
const DEV2 = 'dev_' + 'b'.repeat(40);
const results = [];
async function step(name, fn) {
  try { await fn(); results.push(['PASS', name]); }
  catch (e) { results.push(['FAIL', name, String(e.message).split('\n')[0]]); }
}
function env() {
  const db = makeDb(), sent = [];
  const sendCode = async ({ to, code }) => { sent.push({ to, code }); };
  return { db, sent, sendCode };
}
const start = (e, now, extra = {}) => T.startChallenge({ db: e.db, key: KEY, now, uid: UID, deviceId: DEV, email: 'membre@example.com', ip: '1.2.3.4', sendCode: e.sendCode, ...extra });
const verify = (e, now, code, deviceId = DEV) => T.verifyChallenge({ db: e.db, key: KEY, now, uid: UID, deviceId, code, label: 'Chrome · Android' });
const wrongOf = (c) => (c === '000000' ? '111111' : '000000');
const ccode = (o) => o.error || (o.ok ? 'OK' : '?');
async function expectErr(p, code) {
  try { await p; } catch (e) { assert.equal(e.code, code, `attendu ${code}, reçu ${e.code}`); return e; }
  assert.fail(`attendu ${code}, aucune erreur`);
}

await step('1. Code à 6 chiffres envoyé, jamais stocké en clair', async () => {
  const e = env();
  await start(e, T0);
  assert.equal(e.sent.length, 1);
  assert.match(e.sent[0].code, /^\d{6}$/);
  const challenge = (await e.db.ref(`${T.ROOT}/challenges/${UID}`).get()).val();
  assert.ok(!Object.values(challenge).includes(e.sent[0].code), 'code stocké en clair');
  assert.ok(!JSON.stringify(e.db.root).includes(`"${e.sent[0].code}"`), 'code présent dans la base');
});

await step('2. Renvoi refusé pendant 60 secondes, accepté ensuite', async () => {
  const e = env();
  await start(e, T0);
  const err = await expectErr(start(e, T0 + 30000), 'COOLDOWN');
  assert.ok(err.retryAfterMs > 0);
  await start(e, T0 + 61000);
  assert.equal(e.sent.length, 2);
});

await step('3. Quota : 5 envois par heure, puis refus', async () => {
  const e = env();
  for (let k = 0; k < 5; k++) await start(e, T0 + k * 61000);
  await expectErr(start(e, T0 + 5 * 61000), 'RATE_LIMITED');
  await start(e, T0 + HOURPLUS());
  assert.equal(e.sent.length, 6);
});
function HOURPLUS() { return 3600000 + 1000; }

await step('4. Limite par adresse IP : 20 demandes par heure, sur des comptes différents', async () => {
  const e = env();
  for (let i = 0; i < 20; i++) await T.startChallenge({ db: e.db, key: KEY, now: T0, uid: 'u' + i, deviceId: DEV, email: 'a@b.co', ip: '9.9.9.9', sendCode: e.sendCode });
  await expectErr(T.startChallenge({ db: e.db, key: KEY, now: T0, uid: 'uX', deviceId: DEV, email: 'a@b.co', ip: '9.9.9.9', sendCode: e.sendCode }), 'RATE_LIMITED_IP');
});

await step('5. Cinq mauvais codes : verrouillage, même le bon code est refusé ensuite', async () => {
  const e = env();
  await start(e, T0);
  const good = e.sent[0].code, bad = wrongOf(good);
  for (let i = 1; i <= 4; i++) {
    const err = await expectErr(verify(e, T0 + i * 1000, bad), 'WRONG_CODE');
    assert.equal(err.attemptsLeft, 5 - i);
  }
  await expectErr(verify(e, T0 + 5000, bad), 'LOCKED');
  await expectErr(verify(e, T0 + 6000, good), 'LOCKED');
});

await step('6. Code expiré après 5 minutes : refusé', async () => {
  const e = env();
  await start(e, T0);
  await expectErr(verify(e, T0 + 5 * 60000 + 1, e.sent[0].code), 'EXPIRED');
});

await step('7. Bon code : appareil enregistré, secret remis une fois, seul le hash est stocké', async () => {
  const e = env();
  await start(e, T0);
  const r = await verify(e, T0 + 1000, e.sent[0].code);
  assert.equal(r.ok, true); assert.ok(r.deviceSecret.length >= 40);
  const stored = (await e.db.ref(`${T.ROOT}/devices/${UID}/${DEV}`).get()).val();
  assert.equal(stored.secretHash.length, 64);
  assert.ok(!JSON.stringify(e.db.root).includes(r.deviceSecret), 'secret d’appareil stocké en clair');
  assert.equal((await e.db.ref(`${T.ROOT}/challenges/${UID}`).get()).val(), null, 'défi non supprimé');
});

await step('8. Rejeu du même code : refusé (usage unique)', async () => {
  const e = env();
  await start(e, T0);
  await verify(e, T0 + 1000, e.sent[0].code);
  await expectErr(verify(e, T0 + 2000, e.sent[0].code), 'NO_CHALLENGE');
});

await step('9. Code lié à l’appareil demandeur : un autre appareil ne peut pas le valider', async () => {
  const e = env();
  await start(e, T0);
  await expectErr(verify(e, T0 + 1000, e.sent[0].code, DEV2), 'NO_CHALLENGE');
});

await step('10. Deux validations simultanées du bon code : une seule réussit', async () => {
  const e = env();
  await start(e, T0);
  const res = await Promise.allSettled([verify(e, T0 + 1000, e.sent[0].code), verify(e, T0 + 1000, e.sent[0].code)]);
  assert.equal(res.filter(r => r.status === 'fulfilled').length, 1);
});

await step('11. Échec d’envoi du mail : défi supprimé, aucune trace utilisable', async () => {
  const e = env();
  await expectErr(start(e, T0, { sendCode: async () => { throw new Error('gmail down'); } }), 'MAIL_FAILED');
  assert.equal((await e.db.ref(`${T.ROOT}/challenges/${UID}`).get()).val(), null);
});

await step('12. Accès : secret valide ok ; mauvais secret, appareil inconnu ou révoqué refusés', async () => {
  const e = env();
  await start(e, T0);
  const { deviceSecret } = await verify(e, T0 + 1000, e.sent[0].code);
  assert.equal((await T.authorizeDevice({ db: e.db, now: T0 + 2000, uid: UID, deviceId: DEV, deviceSecret })).ok, true);
  await expectErr(T.authorizeDevice({ db: e.db, now: T0 + 2000, uid: UID, deviceId: DEV, deviceSecret: 'faux' }), 'NOT_TRUSTED');
  await expectErr(T.authorizeDevice({ db: e.db, now: T0 + 2000, uid: UID, deviceId: DEV2, deviceSecret }), 'NOT_TRUSTED');
  await T.revokeDevice({ db: e.db, now: T0 + 3000, uid: UID, deviceId: DEV });
  await expectErr(T.authorizeDevice({ db: e.db, now: T0 + 4000, uid: UID, deviceId: DEV, deviceSecret }), 'NOT_TRUSTED');
});

await step('13. Inactivité de 30 jours : appareil expiré puis révoqué', async () => {
  const e = env();
  await start(e, T0);
  const { deviceSecret } = await verify(e, T0, e.sent[0].code);
  const later = T0 + 30 * 24 * 3600 * 1000 + 1000;
  await expectErr(T.authorizeDevice({ db: e.db, now: later, uid: UID, deviceId: DEV, deviceSecret }), 'DEVICE_EXPIRED');
  await expectErr(T.authorizeDevice({ db: e.db, now: later + 1000, uid: UID, deviceId: DEV, deviceSecret }), 'NOT_TRUSTED');
});

await step('14. Liste des appareils : aucun secret ni hash exposé', async () => {
  const e = env();
  await start(e, T0);
  const { deviceSecret } = await verify(e, T0, e.sent[0].code);
  const list = await T.listDevices({ db: e.db, now: T0 + 1000, uid: UID, currentDeviceId: DEV });
  assert.equal(list.length, 1); assert.equal(list[0].current, true); assert.equal(list[0].active, true);
  const json = JSON.stringify(list);
  assert.ok(!json.includes(deviceSecret) && !json.includes('secretHash'), 'secret ou hash dans la liste');
});

await step('15. Plafond de 10 appareils actifs', async () => {
  const e = env();
  for (let i = 0; i < T.MAX_DEVICES; i++) await T.registerDevice({ db: e.db, now: T0, uid: UID, deviceId: `dev${i}`.padEnd(40, 'x'), label: 'x' });
  await expectErr(T.registerDevice({ db: e.db, now: T0, uid: UID, deviceId: 'nouveau'.padEnd(40, 'x'), label: 'x' }), 'TOO_MANY_DEVICES');
});

await step('16. Codes de récupération : format, usage unique, remplacement', async () => {
  const e = env();
  const { codes } = await T.generateRecoveryCodes({ db: e.db, key: KEY, now: T0, uid: UID });
  assert.equal(codes.length, 10);
  for (const c of codes) assert.match(c, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  const r = await T.consumeRecoveryCode({ db: e.db, key: KEY, now: T0 + 1000, uid: UID, code: codes[0].toLowerCase().replace('-', ' '), deviceId: DEV, label: 'Récupération' });
  assert.equal(r.remaining, 9); assert.ok(r.deviceSecret);
  await expectErr(T.consumeRecoveryCode({ db: e.db, key: KEY, now: T0 + 2000, uid: UID, code: codes[0], deviceId: DEV2 }), 'RECOVERY_INVALID');
  const again = await T.generateRecoveryCodes({ db: e.db, key: KEY, now: T0 + 3000, uid: UID });
  await expectErr(T.consumeRecoveryCode({ db: e.db, key: KEY, now: T0 + 4000, uid: UID, code: codes[2], deviceId: DEV2 }), 'RECOVERY_INVALID'); // ancien jeu invalidé
  const ok = await T.consumeRecoveryCode({ db: e.db, key: KEY, now: T0 + 5000, uid: UID, code: again.codes[0], deviceId: DEV2 });
  assert.equal(ok.ok, true); // nouveau jeu utilisable
});

await step('17. Récupération : 5 tentatives par heure maximum', async () => {
  const e = env();
  await T.generateRecoveryCodes({ db: e.db, key: KEY, now: T0, uid: UID });
  for (let i = 0; i < 5; i++) await expectErr(T.consumeRecoveryCode({ db: e.db, key: KEY, now: T0 + i, uid: UID, code: 'ZZZZ-ZZZZ', deviceId: DEV }), 'RECOVERY_INVALID');
  await expectErr(T.consumeRecoveryCode({ db: e.db, key: KEY, now: T0 + 10, uid: UID, code: 'ZZZZ-ZZZZ', deviceId: DEV }), 'RATE_LIMITED');
});

await step('18. Code hors format : refus immédiat, sans compter comme tentative', async () => {
  const e = env();
  await start(e, T0);
  await expectErr(verify(e, T0 + 1000, '12345'), 'WRONG_CODE');
  const ch = (await e.db.ref(`${T.ROOT}/challenges/${UID}`).get()).val();
  assert.equal(ch.attempts, 0);
});

await step('19. Identifiant d’appareil invalide refusé partout', async () => {
  const e = env();
  await expectErr(start(e, T0, { deviceId: 'court' }), 'DEVICE_ID_INVALID');
  await expectErr(T.authorizeDevice({ db: e.db, now: T0, uid: UID, deviceId: '../../x', deviceSecret: 'a' }), 'NOT_TRUSTED');
});

await step('20. Modèle d’e-mail : code visible, expiration, label échappé, aucun script', async () => {
  const m = buildDeviceCodeEmail({ code: '123456', expiresMinutes: 5, deviceLabel: '<script>x</script>' });
  assert.match(m.html, /123456/); assert.match(m.html, /5 minutes/);
  assert.match(m.html, /&lt;script&gt;/); assert.doesNotMatch(m.html, /<script>/);
  assert.match(m.subject, /123456/); assert.match(m.text, /123456/);
  assert.throws(() => buildDeviceCodeEmail({ code: 'abc' }));
});

await step('21. Génération de codes : six chiffres sur 2000 tirages, zéros initiaux possibles', async () => {
  const seen = new Set();
  for (let i = 0; i < 2000; i++) { const c = T.randomSixDigits(); assert.match(c, /^\d{6}$/); seen.add(c); }
  assert.ok(seen.size > 1900, 'diversité insuffisante');
});

import { requireTrustedDevice } from '../server/_device-gate.js';
await step('22. Passerelle : appareil valide laisse passer ; sinon 403 sans fuite de détail', async () => {
  const e = env();
  await start(e, T0);
  const { deviceSecret } = await verify(e, T0, e.sent[0].code);
  const ok = await requireTrustedDevice({ db: e.db, uid: UID, now: T0 + 1000, req: new Request('https://x/', { headers: { 'x-msdn-device-id': DEV, 'x-msdn-device-secret': deviceSecret } }) });
  assert.equal(ok, null);
  for (const headers of [{}, { 'x-msdn-device-id': DEV, 'x-msdn-device-secret': 'mauvais' }, { 'x-msdn-device-id': DEV2, 'x-msdn-device-secret': deviceSecret }]) {
    const r = await requireTrustedDevice({ db: e.db, uid: UID, now: T0 + 1000, req: new Request('https://x/', { headers }) });
    assert.equal(r.status, 403);
    const body = await r.text();
    assert.ok(!body.includes(deviceSecret) && body.includes('DEVICE_NOT_TRUSTED'));
  }
  const expired = await requireTrustedDevice({ db: e.db, uid: UID, now: T0 + 31 * 24 * 3600 * 1000, req: new Request('https://x/', { headers: { 'x-msdn-device-id': DEV, 'x-msdn-device-secret': deviceSecret } }) });
  assert.equal((await expired.json()).code, 'DEVICE_EXPIRED');
});

const failed = results.filter(r => r[0] === 'FAIL');
for (const [s, n, d] of results) console.log(`${s}  ${n}${d ? '  -> ' + d : ''}`);
console.log(`\n${results.length - failed.length}/${results.length} tests réussis`);
process.exit(failed.length ? 1 : 0);
