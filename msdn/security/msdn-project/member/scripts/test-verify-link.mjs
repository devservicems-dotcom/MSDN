// Lien de vérification MSDN (repli quand Firebase refuse de créer le lien d'action).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { generateKeyPairSync } from 'node:crypto';
import { verifyLinkKey, createVerifyToken, readVerifyToken, handleVerifyLink } from '../server/_verify-link.js';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
const key = verifyLinkKey(JSON.stringify({ private_key: privateKey }));
assert.throws(() => verifyLinkKey('{}'), /FIREBASE_CONFIG_MISSING/);

const now = Date.now();
const token = createVerifyToken(key, { uid: 'uid123', email: 'Ami@Example.com', app: 'shop', now });
const read = readVerifyToken(key, token, now + 1000);
assert.equal(read.ok, true); assert.equal(read.uid, 'uid123'); assert.equal(read.app, 'shop');
assert.equal(readVerifyToken(key, token, now + 25 * 3600 * 1000).reason, 'EXPIRED', 'le lien expire après 24 h');
assert.equal(readVerifyToken(key, token.slice(0, -2) + 'xx').ok, false, 'signature modifiée refusée');
const otherKey = verifyLinkKey(JSON.stringify({ private_key: privateKey + 'x'.repeat(10) }));
assert.equal(readVerifyToken(otherKey, token).ok, false, 'une autre clé refuse le jeton');
const forged = Buffer.from(JSON.stringify({ u: 'victim', e: 'x', a: 'member', x: now + 1e9 })).toString('base64url') + '.' + token.split('.')[1];
assert.equal(readVerifyToken(key, forged).ok, false, 'contenu modifié refusé');

function fakeAuth(user) {
  const calls = [];
  return { calls, getUser: async (uid) => { if (uid !== user.uid) throw Object.assign(new Error('nf'), { code: 'auth/user-not-found' }); return user; }, updateUser: async (uid, patch) => { calls.push([uid, patch]); Object.assign(user, patch); } };
}
const url = 'https://msdigitalnetwork.site/fn/auth-email?confirm=' + token;
const opts = (auth) => ({ auth, key, returnUrl: 'https://msdigitalnetwork.site/shop/' });

// GET : page avec bouton, aucune validation (un antivirus qui ouvre le lien ne valide pas le compte).
let auth = fakeAuth({ uid: 'uid123', email: 'ami@example.com', emailVerified: false });
let res = await handleVerifyLink(new Request(url), opts(auth));
let html = await res.text();
assert.equal(res.status, 200); assert.match(html, /<form method="post"/); assert.equal(auth.calls.length, 0);
assert.equal(res.headers.get('referrer-policy'), 'same-origin');

// POST : le compte devient vérifié.
res = await handleVerifyLink(new Request(url, { method: 'POST' }), opts(auth));
assert.equal(res.status, 200); assert.deepEqual(auth.calls, [['uid123', { emailVerified: true }]]);
assert.match(await res.text(), /Adresse e-mail vérifiée/);

// Adresse changée depuis l'envoi, compte désactivé, compte inconnu, jeton invalide : jamais de validation.
for (const user of [{ uid: 'uid123', email: 'autre@example.com', emailVerified: false }, { uid: 'uid123', email: 'ami@example.com', emailVerified: false, disabled: true }, { uid: 'zzz', email: 'ami@example.com', emailVerified: false }]) {
  auth = fakeAuth(user);
  res = await handleVerifyLink(new Request(url, { method: 'POST' }), opts(auth));
  assert.equal(res.status, 400); assert.equal(auth.calls.length, 0);
}
auth = fakeAuth({ uid: 'uid123', email: 'ami@example.com', emailVerified: false });
res = await handleVerifyLink(new Request('https://msdigitalnetwork.site/fn/auth-email?confirm=abc.def', { method: 'POST' }), opts(auth));
assert.equal(res.status, 400); assert.equal(auth.calls.length, 0);

// Câblage : les deux serveurs utilisent le repli et n'insistent plus trois fois auprès de Firebase.
const member = fs.readFileSync(new URL('../server/auth-email.js', import.meta.url), 'utf8');
const founder = fs.readFileSync(new URL('../../founder/server/auth-email.mjs', import.meta.url), 'utf8');
assert.match(member, /linkType: "msdn"/); assert.match(member, /handleVerifyLink\(req/);
assert.match(member, /continue-ur\[il\]\|unauthorized-domain/);
assert.match(founder, /createVerifyToken\(/); assert.match(founder, /handleVerifyLink\(req/);
assert.equal(fs.readFileSync(new URL('../server/_verify-link.js', import.meta.url), 'utf8'), fs.readFileSync(new URL('../../founder/server/_verify-link.js', import.meta.url), 'utf8'), 'les deux copies doivent rester identiques');
console.log('MSDN lien de vérification de secours : OK');
