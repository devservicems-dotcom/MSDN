import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFile(path.join(root, p), 'utf8');
const [client, server, rules, founderRules, gift, agora] = await Promise.all([
  read('public/utilisateur/app.js'),
  read('server/live-token.js'),
  read('database.rules.json'),
  read('../founder/database.rules.json'),
  read('server/live-gift.js'),
  read('public/utilisateur/live-agora.js'),
]);
assert.match(client, /status:agora\?'preparing':'live'/, 'integrated live must remain hidden during preflight');
assert.ok(client.includes("await set(ref(db,'lives/'+id+'/status'),'live')"), 'integrated live must only become live after successful preflight');
assert.match(client, /setup_failed/, 'failed preflight must not publish a live');
assert.match(client, /BIENTÔT DISPONIBLE/, 'public interface must show coming soon');
assert.match(client, /name=\"agora\" type=\"checkbox\" disabled/, 'integrated streaming must remain disabled until live credentials are validated');
assert.match(server, /hostPreflight = wantsHost && isHost && live\.status === "preparing"/, 'only host may preflight a preparing live');
assert.match(server, /AGORA_APP_ID/); assert.match(server, /AGORA_APP_CERTIFICATE/);
for (const r of [rules, founderRules]) {
  assert.match(r, /newData\.child\('status'\)\.val\(\) === 'preparing'/);
  assert.match(r, /newData\.child\('status'\)\.val\(\) === 'setup_failed'/);
}
assert.match(gift, /status !== "live"|status === "live"/, 'gifts must be tied to an active live');
assert.match(gift, /LIVE_GIFTS_NOT_READY/, 'gifts must remain disabled until Agora is configured and opened');
assert.match(gift, /live\.mode !== "agora"/, 'gifts cannot be sent to an external live link');
assert.match(agora, /AgoraRTC|agora/, 'Agora client module must be present');
console.log('OK: MS Live preflight, public coming-soon state, Agora and Firebase rules');
