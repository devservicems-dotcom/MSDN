import { readFile, stat } from 'node:fs/promises';
import assert from 'node:assert/strict';
const root = new URL('../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');
const [landing, memberShell, translation, taskSubmission, withdrawals, campaign, notifier, memberEnv, founderEnv, memberWrangler, founderWrangler, pushHelper, memberPush, founderPush] = await Promise.all([
  read('public/index.html'),
  read('public/utilisateur/index.html'),
  read('public/translate.js'),
  read('server/task-submission.js'),
  read('server/withdrawal-action.js'),
  read('server/business-campaign-submit.js'),
  read('server/_notify.js'),
  read('.env.example'),
  read('../founder/.env.example'),
  read('wrangler.toml'),
  read('../founder/wrangler.toml'),
  read('server/_webpush.js'),
  read('public/utilisateur/push.js'),
  read('../founder/public/fondateur/assets/js/push.js')
]);
assert.match(landing, /property="og:image" content="https:\/\/(msdigitalnetwork\.site|msdn-membres\.msdigitalnetwork\.workers\.dev)\/og-image\.png"/);
assert.match(landing, /property="og:url"/);
assert.match(memberShell, /property="og:image" content="https:\/\/msdigitalnetwork\.site\/og-image\.png"/);
assert.match(memberShell, /name="twitter:card" content="summary_large_image"/);
await stat(new URL('public/og-image.png', root));
assert.match(translation, /#msdnLang\{display:block!important/);
assert.match(translation, /location\.reload\(\)/);
assert.match(translation, /applyCurrentLanguage\(0\)/);
assert.doesNotMatch(translation, /box\.style\.display\s*=\s*'none'/);
assert.match(taskSubmission, /notifyFounder\(db, \{ title: "Preuve à valider"/);
assert.match(taskSubmission, /notifyMember\(db, user\.uid/);
assert.match(withdrawals, /title: "Nouvelle demande de retrait"/);
assert.match(withdrawals, /title: "Demande de retrait annulée"/);
assert.match(campaign, /title: "Nouvelle campagne à examiner"/);
assert.match(campaign, /title: "Campagne transmise"/);
assert.match(notifier, /process\.env\.FOUNDER_UID/);
for (const env of [memberEnv, founderEnv]) {
  assert.match(env, /VAPID_PUBLIC_KEY=/);
  assert.match(env, /VAPID_PRIVATE_KEY=/);
  assert.match(env, /VAPID_SUBJECT=/);
  assert.match(env, /même paire VAPID/i);
}
assert.match(memberWrangler, /^keep_vars\s*=\s*true/m);
assert.match(founderWrangler, /^keep_vars\s*=\s*true/m);
assert.match(pushHelper, /VAPID_PUBLIC_KEY/);
assert.match(pushHelper, /VAPID_PRIVATE_KEY/);
assert.match(memberPush, /sameApplicationKey\(sub, applicationServerKey, cfg\.publicKey\)/);
assert.match(memberPush, /msdn_vapid_public_key/);
assert.match(memberPush, /await sub\.unsubscribe\(\)/);
assert.match(founderPush, /sameApplicationKey\(subscription, applicationServerKey, config\.publicKey\)/);
assert.match(founderPush, /msdn_vapid_public_key/);
assert.match(founderPush, /await subscription\.unsubscribe\(\)/);
assert.match(founderPush, /Activation impossible :/);
assert.doesNotMatch(founderPush, /Activation impossible pour le moment\./);
const memberSw = await read('public/sw.js');
const founderSw = await read('../founder/public/sw.js');
assert.match(memberSw, /title:'Découvrir'/);
assert.match(founderSw, /title: 'Découvrir'/);
assert.match(memberSw, /showNotification/);
assert.match(founderSw, /showNotification/);
console.log('Tests partage, invitations, traduction, notifications Android « Découvrir », Web Push et conservation des variables OK.');
