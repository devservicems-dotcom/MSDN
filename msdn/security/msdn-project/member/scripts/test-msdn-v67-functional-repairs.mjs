import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');
const memberApp = read('public/utilisateur/app.js');
const memberHtml = read('public/utilisateur/index.html');
const memberCss = read('public/utilisateur/ui-repair-v67.css');
const removeApi = read('server/content-remove.js');
const authApi = read('server/auth-email.js');
const emailTemplate = read('server/_premium-mail.js');
const founderRoot = path.resolve(root, '../founder');
const founderApp = fs.readFileSync(path.join(founderRoot, 'public/fondateur/assets/js/app.js'), 'utf8');
const founderHtml = fs.readFileSync(path.join(founderRoot, 'public/fondateur/index.html'), 'utf8');
const founderCss = fs.readFileSync(path.join(founderRoot, 'public/fondateur/assets/css/ui-repair-v67.css'), 'utf8');
const teamApi = fs.readFileSync(path.join(founderRoot, 'server/founder/team.mjs'), 'utf8');

// E-mail de vérification : domaine personnalisé puis action handler Firebase par défaut.
assert.match(authApi, /createVerificationLink/);
assert.match(authApi, /generateEmailVerificationLink\(/);
assert.match(memberApp, /sendEmailVerification\(firebaseUser\)/);
assert.match(emailTemplate, /icons\/icon-192\.png/);
assert.match(emailTemplate, /Vérifier mon adresse e-mail/);
assert.match(emailTemplate, /name=\"viewport\"/);
assert.match(emailTemplate, /alt=\"MS Digital Network\"/);

// Invitation Founder Center : envoi e-mail, renvoi, annulation et suppression sécurisés.
for (const action of ['resend-invite', 'cancel-invite', 'delete-invite']) assert.ok(teamApi.includes(action), `Missing server invite action ${action}`);
for (const action of ['resend', 'cancel', 'delete', 'attach']) assert.ok(founderApp.includes(`data-invite-action="${action}"`), `Missing Founder UI action ${action}`);
assert.match(founderApp, /result\.delivery\?\.ok/);
assert.match(teamApi, /sendInvitationEmail\(invite, email\)/);
assert.match(teamApi, /icons\/icon-192\.png/);
assert.match(teamApi, /Ouvrir le Founder Center/);
assert.match(teamApi, /name=\"viewport\"/);
assert.match(teamApi, /status !== 'pending'/);

// Marketplace / e-books : anciennes copies prises en charge et contenus retirés masqués.
assert.match(removeApi, /publicMarketplace\/\$\{id\}/);
assert.match(removeApi, /publicConfig\/marketplace\/\$\{id\}/);
assert.match(removeApi, /publicEbooks\/\$\{id\}/);
assert.match(memberApp, /status!=='removed'&&p\.status!=='archived'/);
assert.match(memberApp, /status!=='removed'&&x\.status!=='archived'/);
assert.match(memberApp, /function contentOwnerUid/);
assert.match(memberApp, /function openContentMenu/);
assert.match(memberApp, /document\.body\.appendChild\(menu\)/);
assert.match(memberCss, /content-menu-portal/);
assert.match(memberHtml, /ui-repair-v67\.css\?v=20261123-ui-repair-v67/);
assert.match(memberHtml, /app\.js\?v=[^"']+/);
assert.match(founderCss, /data-table tbody td/);
assert.match(founderCss, /invite-card-actions/);
assert.match(founderHtml, /ui-repair-v67\.css\?v=20261123-ui-repair-v67/);
assert.match(founderHtml, /app\.js\?v=\d{8}-[\w-]+/);
console.log('MSDN V67 functional repairs: verification fallback, Founder invite actions, product/e-book lifecycle, mobile menu portal and contrast: OK.');
