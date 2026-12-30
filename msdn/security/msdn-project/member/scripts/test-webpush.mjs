// Tests de l'envoi Web Push (sans dépendance Node) : en-têtes, signature VAPID, chiffrement, abonnement expiré, nettoyage.
import http from 'node:http';
import crypto from 'node:crypto';
import { sendWebPush, b64uToBytes, bytesToB64u, vapidSubjectFingerprint } from '../server/_webpush.js';
import { pushToUid } from '../server/_push-helper.js';

const subtle = globalThis.crypto.subtle;
const vapidPair = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const vapidJwk = await subtle.exportKey('jwk', vapidPair.privateKey);
const vapidPublic = bytesToB64u(new Uint8Array(await subtle.exportKey('raw', vapidPair.publicKey)));
const vapid = { subject: 'mailto:test@example.com', publicKey: vapidPublic, privateKey: vapidJwk.d };
const subjectFp = await vapidSubjectFingerprint(vapid.subject);
if (!subjectFp || subjectFp !== await vapidSubjectFingerprint('mailto:test@example.com') || subjectFp === await vapidSubjectFingerprint('mailto:other@example.com')) throw new Error('Empreinte VAPID_SUBJECT invalide.');
const ua = crypto.createECDH('prime256v1'); ua.generateKeys();
const uaPublic = bytesToB64u(ua.getPublicKey());
const auth = crypto.randomBytes(16); const authB64u = bytesToB64u(auth);

const received = [];
const server = http.createServer((req, res) => {
  const chunks = []; req.on('data', c => chunks.push(c));
  req.on('end', () => { received.push({ url: req.url, headers: req.headers, body: Buffer.concat(chunks) }); res.writeHead(req.url.includes('gone') ? 410 : 201); res.end(); });
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const fail = (m) => { server.close(); console.error('Test Web Push ÉCHOUÉ : ' + m); process.exit(1); };

// 1) Envoi : en-têtes, signature VAPID, déchiffrement indépendant du message
const sub = { endpoint: base + '/push', keys: { p256dh: uaPublic, auth: authB64u } };
const result = await sendWebPush(sub, 'Bonjour MSDN', { ttl: 3600, vapid });
if (result.statusCode !== 201) fail('statut attendu 201');
const req = received[0], h = req.headers;
if (h['ttl'] !== '3600' || h['content-encoding'] !== 'aes128gcm') fail('en-têtes incorrects');
const m = String(h['authorization'] || '').match(/^vapid t=([^,]+), k=(.+)$/);
if (!m) fail('Authorization VAPID mal formé');
const [hdr, claims, sig] = m[1].split('.');
const okSig = await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, await subtle.importKey('raw', b64uToBytes(m[2]), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']), b64uToBytes(sig), Buffer.from(`${hdr}.${claims}`));
const c = JSON.parse(Buffer.from(b64uToBytes(claims)).toString('utf8'));
if (!okSig || c.aud !== base || c.sub !== vapid.subject || c.exp <= Math.floor(Date.now() / 1000) || m[2] !== vapidPublic) fail('signature VAPID invalide');
const body = req.body, salt = body.subarray(0, 16), idlen = body[20], asPublic = body.subarray(21, 21 + idlen), ct = body.subarray(21 + idlen);
const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();
const ikm = hmac(hmac(auth, ua.computeSecret(asPublic)), Buffer.concat([Buffer.from('WebPush: info\0'), ua.getPublicKey(), asPublic, Buffer.from([1])]));
const prk = hmac(salt, ikm);
const cek = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: aes128gcm\0'), Buffer.from([1])])).subarray(0, 16);
const nonce = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: nonce\0'), Buffer.from([1])])).subarray(0, 12);
const decipher = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
decipher.setAuthTag(ct.subarray(ct.length - 16));
const plain = Buffer.concat([decipher.update(ct.subarray(0, ct.length - 16)), decipher.final()]);
if (plain.subarray(0, plain.length - 1).toString('utf8') !== 'Bonjour MSDN' || plain[plain.length - 1] !== 2) fail('déchiffrement incorrect');

// 2) Abonnement expiré : code 410 remonté
let gone = null;
try { await sendWebPush({ endpoint: base + '/gone', keys: sub.keys }, 'x', { vapid }); } catch (e) { gone = e.statusCode; }
if (gone !== 410) fail('code 410 attendu');

// 3) Diffusion à un membre : un appareil reçoit, un appareil expiré est retiré de la base
const removed = [];
const subs = { good: sub, gone: { endpoint: base + '/gone', keys: sub.keys } };
const fakeDb = { ref(path) { return { async get() { return { exists: () => true, val: () => (path.endsWith('/user1') ? subs : null) }; }, async remove() { removed.push(path); } }; } };
process.env.VAPID_PUBLIC_KEY = vapidPublic; process.env.VAPID_PRIVATE_KEY = vapidJwk.d; process.env.VAPID_SUBJECT = vapid.subject;
const delivered = await pushToUid(fakeDb, 'user1', { title: 'Test', body: 'Message', url: '/utilisateur/' });
if (delivered.sent !== 1) fail('un envoi attendu');
if (!removed.some(p => p.endsWith('/gone'))) fail('abonnement expiré non supprimé');

server.close();
console.log('Test Web Push OK : en-têtes, signature VAPID, chiffrement vérifiés ; abonnements expirés nettoyés.');
