import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const read = (p) => fs.readFileSync(path.resolve(p), 'utf8');
const palette = new Set(['#0b1f44', '#155eef', '#b9d4f8', '#ffffff', '#f1f5fc']);
const auth = read('server/auth-email.js');
const app = read('public/utilisateur/app.js');
const notify = read('server/_notify.js');
const rules = read('database.rules.json');
const deviceMail = read('server/_device-mail.js');
const premiumMail = read('server/_premium-mail.js');

assert.match(auth, /if\s*\(action\s*===\s*"resend-verification"\)[\s\S]*?Bearer\\s\+/);
assert.match(auth, /verifyToken\(auth,\s*bearer\)/);
assert.match(auth, /auth\.verifyIdToken\(token,\s*true\)/, 'Le contrôle de révocation reste le premier essai.');
assert.match(auth, /auth\.getUser\(identity\.uid\)/);
assert.match(auth, /EMAIL_ACCOUNT_MISMATCH/);
assert.doesNotMatch(auth, /getUserByEmail\s*\(/);
assert.match(auth, /passwordResetIp[\s\S]*?passwordResetEmail/);
assert.match(auth, /verificationEmailIp|verificationEmail/);
assert.match(auth, /welcomeEmail[\s\S]*?86400000/);
assert.match(auth, /REQUEST_TOO_LARGE/);
assert.match(auth, /cache-control": "no-store"/);

assert.match(app, /Reconnecte-toi avec le compte concerné pour renvoyer l’e-mail de vérification/);
assert.doesNotMatch(app, /body:\s*JSON\.stringify\(\{\s*action:\s*['"]resend-verification['"],\s*email\s*\}\)/);
assert.match(app, /setPersistence\(auth,browserLocalPersistence\)/);
assert.match(app, /localStorage\.setItem\('msdn-theme'/);

assert.match(notify, /notificationDedupe/);
assert.match(notify, /DEDUPE_WINDOW_MS\s*=\s*120000/);
assert.match(notify, /DEDUPE_MAX_KEYS\s*=\s*20/);
assert.match(notify, /while\s*\(entries\.length\s*>\s*DEDUPE_MAX_KEYS\)/);
assert.match(notify, /if\s*\(!await claimNotification/);

const parsedRules = JSON.parse(rules);
assert.equal(parsedRules.rules['.read'], false);
assert.equal(parsedRules.rules['.write'], false);
assert.equal(read('database.rules.json'), read('../founder/database.rules.json'), 'Les règles Realtime Database des deux portails doivent rester identiques.');

// La charte autorise désormais des nuances (bloc Delivery, accents dorés) dans styles.css et app.css :
// le contrôle strict des 5 couleurs reste appliqué aux couches de thème historiques.
for (const file of ['public/utilisateur/theme-msdn-blue.css', 'public/utilisateur/ui-repair-v67.css']) {
  const css = read(file);
  for (const m of css.matchAll(/#[0-9a-f]{3}(?:[0-9a-f]|[0-9a-f]{3}|[0-9a-f]{5})?\b/gi)) {
    let hex = m[0].toLowerCase();
    if (hex.length === 4) hex = '#' + [...hex.slice(1)].map(c => c + c).join('');
    else if (hex.length === 5) hex = '#' + [...hex.slice(1, 4)].map(c => c + c).join('');
    else if (hex.length === 8 || hex.length === 9) hex = hex.slice(0, 7);
    assert(palette.has(hex), `Couleur hors charte dans ${file}: ${m[0]}`);
  }
}
for (const [file, source] of [['server/_premium-mail.js', premiumMail], ['server/_device-mail.js', deviceMail]]) {
  assert.doesNotMatch(source, /#d4a84b|#b8860b|goldenrod/i, `Couleur dorée trouvée dans ${file}`);
  assert.match(source, /msdigitalnetwork\.site\/icons\/icon-192\.png/, `Logo MSDN absent de ${file}`);
}

const memberHtml = read('public/utilisateur/index.html');
assert.match(memberHtml, /app\.js\?v=[^"']+/);
assert.match(memberHtml, /msdnv68=1/);
assert.match(memberHtml, /name="theme-color" content="#0B1F44"/i);
console.log('MSDN audit v68: anti-énumération, limitation d’envoi, déduplication bornée, séparation Firebase, palette, logo et cache : OK (tests statiques)');
