// Identité d'expéditeur : From honnête, Reply-To professionnel, alias seulement après validation Gmail.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mailHeaders, mailIdentity, sendAsRoles } from '../server/_mail-identity.js';

const GMAIL = 'msdigitalnetworkofficiel@gmail.com';
assert.deepEqual(mailHeaders({ role: 'noreply', mailbox: GMAIL, rawSendAs: '' }), [
  `From: MS DIGITAL NETWORK <${GMAIL}>`, 'Reply-To: support@msdigitalnetwork.site', 'Auto-Submitted: auto-generated',
]);
assert.equal(mailHeaders({ role: 'noreply', mailbox: GMAIL, rawSendAs: 'noreply' })[0], 'From: MS DIGITAL NETWORK <noreply@msdigitalnetwork.site>');
assert.deepEqual(mailHeaders({ role: 'officiel', mailbox: GMAIL, rawSendAs: 'all' }), [
  'From: MS DIGITAL NETWORK OFFICIEL <officiel@msdigitalnetwork.site>', 'Reply-To: officiel@msdigitalnetwork.site',
]);
assert.deepEqual(mailHeaders({ role: 'support', mailbox: GMAIL, rawSendAs: 'noreply' }), [
  `From: SUPPORT MS DIGITAL NETWORK <${GMAIL}>`, 'Reply-To: support@msdigitalnetwork.site',
]);
assert.equal(mailIdentity('inconnu', GMAIL, '').role, 'noreply');
assert.deepEqual([...sendAsRoles('admin, Support ;x')], ['support']);
assert.ok(mailHeaders({ role: 'officiel', mailbox: GMAIL, unsubscribe: true, rawSendAs: '' }).some(h => h.startsWith('List-Unsubscribe: <mailto:support@msdigitalnetwork.site')));
// Le Fondateur utilise exactement le même module.
assert.equal(fs.readFileSync(new URL('../server/_mail-identity.js', import.meta.url), 'utf8'), fs.readFileSync(new URL('../../founder/server/founder/_mail-identity.mjs', import.meta.url), 'utf8'));
// Aucun secret ni jeton dans le JavaScript public.
for (const f of ['../public/utilisateur/app.js', '../public/utilisateur/paiement.js']) {
  const s = fs.readFileSync(new URL(f, import.meta.url), 'utf8');
  assert.doesNotMatch(s, /GOOGLE_OAUTH_CLIENT_SECRET|GMAIL_TOKEN_ENCRYPTION_KEY|-----BEGIN PRIVATE KEY-----/);
}
const pay = fs.readFileSync(new URL('../public/utilisateur/paiement.js', import.meta.url), 'utf8');
assert.match(pay, /id=\"continuePayment\" target=\"_blank\"/);
assert.match(pay, /safeRedirect/);
assert.doesNotMatch(pay, /location\.assign\(checked\)/, 'le suivi ne doit pas quitter automatiquement la page MSDN');
console.log('MSDN e-mails : identité expéditeur, Reply-To, redirection OTP : OK');
