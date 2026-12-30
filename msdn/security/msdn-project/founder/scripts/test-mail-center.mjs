import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildRawMessage, messageText } from '../server/mail-center.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const server = read('../server/mail-center.js');
const ui = read('../public/fondateur/assets/js/mail-center.js');
const oauth = fs.readFileSync(new URL('../../member/server/gmail-oauth.js', import.meta.url), 'utf8');
const memberWorker = fs.readFileSync(new URL('../../member/src/worker.js', import.meta.url), 'utf8');
const worker = read('../src/worker.js');

assert.match(server, /user\.uid !== FOUNDER_UID/);
assert.match(server, /body\.confirmed !== true/);
assert.match(server, /current === null/);
assert.match(server, /messageId/);
assert.match(server, /REPLY_METADATA_MISSING/);
assert.match(server, /UNCERTAIN/);
assert.match(ui, /window\.confirm\('Déconnecter/);
assert.match(ui, /Envoi à vérifier/);
assert.match(ui, /m\.status === 'uncertain'/);
assert.doesNotMatch(ui, /client_secret|refresh_token|GOOGLE_OAUTH/);
assert.match(worker, /'mail-center': h_mail_center/);
assert.match(oauth, /path\.endsWith\("\/revoke"\)/);
assert.match(oauth, /verifyIdToken\(bearer, true\)/);
assert.match(memberWorker, /gmail-oauth\(\?:\\\/\(\?:start\|callback\|revoke\)\)/);

const raw = Buffer.from(buildRawMessage({
  to: 'destinataire@example.net',
  subject: 'Réponse – MSDN',
  message: 'Bonjour\nVoici la réponse.',
  sender: 'msdigitalnetworkofficiel@gmail.com',
  messageId: '<1766794074000-0123456789abcdef@msdigitalnetwork.site>',
  inReplyTo: '<parent@example.org>',
  references: '<ancestor@example.org>',
}), 'base64url').toString('utf8');
assert.match(raw, /Message-ID: <1766794074000-0123456789abcdef@msdigitalnetwork\.site>/);
assert.match(raw, /In-Reply-To: <parent@example\.org>/);
assert.match(raw, /References: <ancestor@example\.org> <parent@example\.org>/);
assert.match(raw, /Content-Type: multipart\/alternative/);
const signedBody64 = Buffer.from('Bonjour\nVoici la réponse.\n\n-- \nMS DIGITAL NETWORK (MSDN)\nhttps://msdigitalnetwork.site\n', 'utf8').toString('base64');
assert.ok(raw.replace(/\r?\n/g, '').includes(signedBody64), 'Le corps texte doit inclure la signature MSDN exacte.');
assert.equal(messageText({ mimeType: 'text/plain', body: { data: Buffer.from('Bonjour MSDN').toString('base64url') } }), 'Bonjour MSDN');
assert.equal(messageText({ mimeType: 'text/html', body: { data: Buffer.from('<p>Bonjour</p><script>secret()</script>').toString('base64url') } }), 'Bonjour');

console.log('MSDN MAIL CENTER behavioral/static checks: OK');
