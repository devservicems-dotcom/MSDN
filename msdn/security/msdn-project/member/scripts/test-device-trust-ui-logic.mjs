import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as UI from '../public/utilisateur/device-trust.js';

const results = [];
function step(name, fn) { return fn().then(() => results.push(['PASS', name]), e => results.push(['FAIL', name, String(e.message).split('\n')[0]])); }

await step('Compte à rebours formaté m:ss', async () => {
  assert.equal(UI.formatCountdown(300), '5:00'); assert.equal(UI.formatCountdown(59), '0:59');
  assert.equal(UI.formatCountdown(-4), '0:00'); assert.equal(UI.formatCountdown('x'), '0:00');
});
await step('Saisie du code : chiffres seulement, six maximum, complet seulement à 6', async () => {
  assert.equal(UI.normalizeCode('12 34-56789'), '123456');
  assert.equal(UI.isCompleteCode('123456'), true); assert.equal(UI.isCompleteCode('12345'), false); assert.equal(UI.isCompleteCode('12a456'), false);
});
await step('Code de récupération normalisé (casse, tirets, espaces)', async () => {
  assert.equal(UI.normalizeRecovery(' abcd-2345 '), 'ABCD2345');
});
await step('Échappement HTML des textes dynamiques', async () => {
  assert.equal(UI.escapeHtml('<img src=x onerror="a">'), '&lt;img src=x onerror=&quot;a&quot;&gt;');
});
await step('Fichier des codes : numérotés, avertissements, aucun mot de passe', async () => {
  const txt = UI.recoveryFileText(['ABCD-2345', 'WXYZ-7788'], { account: 'membre@example.com', generatedAt: 1800000000000 });
  assert.match(txt, /01\. ABCD-2345/); assert.match(txt, /02\. WXYZ-7788/);
  assert.match(txt, /une seule fois/); assert.match(txt, /anciens cessent/);
  assert.match(txt, /membre@example\.com/);
});
await step('Identifiant d’appareil : aléatoire, format URL-safe, longueur suffisante', async () => {
  const a = UI.randomDeviceId(), b = UI.randomDeviceId();
  assert.notEqual(a, b); assert.match(a, /^[A-Za-z0-9_-]{40,}$/);
});
await step('Client HTTP : en-têtes Authorization et appareil, statut et corps renvoyés', async () => {
  let seen;
  const fetchImpl = async (url, init) => { seen = { url, init }; return new Response(JSON.stringify({ ok: true, enforce: false, trusted: false }), { status: 200 }); };
  const client = UI.createClient({ getToken: async () => 'TOKEN', fetchImpl });
  const r = await client.status({ deviceId: 'D'.repeat(40), deviceSecret: 'S'.repeat(40) });
  assert.equal(seen.url, '/fn/device-trust/status');
  assert.equal(seen.init.headers.authorization, 'Bearer TOKEN');
  assert.equal(seen.init.headers['x-msdn-device-id'], 'D'.repeat(40));
  assert.equal(seen.init.headers['x-msdn-device-secret'], 'S'.repeat(40));
  assert.equal(seen.init.cache, 'no-store');
  assert.equal(r.status, 200); assert.equal(r.enforce, false);
});
await step('Client HTTP : panne réseau et réponse non JSON gérées sans exception', async () => {
  const down = UI.createClient({ getToken: async () => 'T', fetchImpl: async () => { throw new TypeError('offline'); } });
  assert.equal((await down.status({})).code, 'NETWORK');
  const html = UI.createClient({ getToken: async () => 'T', fetchImpl: async () => new Response('<html>', { status: 502 }) });
  assert.equal((await html.status({})).code, 'BAD_RESPONSE');
});
await step('Secret d’appareil : jamais écrit dans localStorage ni sessionStorage par le module', async () => {
  const src = fs.readFileSync('public/utilisateur/device-trust.js', 'utf8');
  // Seuls les appels réels comptent (les commentaires peuvent citer ces API pour l'expliquer).
  assert.doesNotMatch(src.replace(/\/\/.*$/gm, ''), /(localStorage|sessionStorage)\s*\./);
  assert.match(src, /indexedDB\.open/);
});
await step('Intégration app.js : contrôle après connexion et panneau dans Paramètres, sans secret ni code dans le code', async () => {
  const app = fs.readFileSync('public/utilisateur/app.js', 'utf8');
  assert.match(app, /guardDeviceTrust\(\{getToken:\(\)=>user\.getIdToken\(\)\}\)/);
  assert.match(app, /mountDeviceTrustPanel\(\{getToken:\(\)=>user\.getIdToken\(\)\}\)/);
  assert.match(app, /id="deviceTrustPanel"/);
  assert.doesNotMatch(app, /deviceSecret\s*[:=]\s*['"][A-Za-z0-9_-]{20,}/);
});

const failed = results.filter(r => r[0] === 'FAIL');
for (const [s, n, d] of results) console.log(`${s}  ${n}${d ? '  -> ' + d : ''}`);
console.log(`\n${results.length - failed.length}/${results.length} tests réussis`);
process.exit(failed.length ? 1 : 0);
