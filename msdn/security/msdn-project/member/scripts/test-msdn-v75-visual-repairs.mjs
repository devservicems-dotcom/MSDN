import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = p => fs.readFileSync(p, 'utf8');
const memberHtml = read('public/utilisateur/index.html');
const publicHtml = read('public/index.html');
const app = read('public/utilisateur/app.js');
const css = read('public/utilisateur/ui-polish-v75.css');
const homeCss = read('public/public-contrast-v75.css');

assert.match(memberHtml, /ui-polish-v75\.css\?v=/, 'La dernière couche de réparation doit être chargée par Membres.');
assert.ok(memberHtml.indexOf('ui-polish-v75.css') > memberHtml.indexOf('public-contrast-v73.css'), 'La couche V75 doit suivre les anciennes règles de thème.');
assert.match(publicHtml, /(public-contrast-v75|home-optimized)\.css\?v=/, 'La page publique doit charger la palette V75.');
for (const theme of ['light', 'dark']) {
  assert.ok(css.includes(`:root[data-msdn-theme="${theme}"]`), `Thème Membres ${theme} manquant.`);
  assert.ok(homeCss.includes(`:root[data-msdn-theme="${theme}"]`), `Thème public ${theme} manquant.`);
}
assert.match(css, /\.landing-links a\{[^}]*color:#c5d9f6!important/s, 'Les liens du pied de page doivent rester contrastés sur le fond sombre.');
assert.match(css, /\.msdn-video-showcase h2/, 'Le titre de la vidéothèque doit avoir un style explicite.');
assert.match(css, /\.video-category-tabs button\.active/, 'Les filtres de la vidéothèque doivent avoir un état actif visible.');
assert.match(css, /\.modal-actions/, 'Les groupes de boutons doivent pouvoir se réorganiser.');
assert.match(css, /data-msdn-tier="starter"/, 'Le style Starter doit être distinct.');
assert.match(css, /data-msdn-tier="vip"/, 'Le style VIP doit être distinct.');
assert.match(css, /data-msdn-tier="partner"/, 'Le style Partenaire doit être distinct.');
assert.match(app, /function badgeVerified\(\)\{return partnerIsActive\(\)\}/, 'Le badge vérifié doit exiger un Partenaire actif et le Statut Pro approuvé.');
assert.match(app, /landing-footer-tagline/, 'Le pied de page doit présenter son accroche dans son bloc unique.');
assert.match(app, /<footer id="landingFooter" class="landing-footer" hidden><\/footer>/, 'Le pied de page dynamique doit rester le seul footer de l’accueil public connecté.');
assert.doesNotMatch(app, /<footer>© \$\{new Date\(\)\.getFullYear\(\)\} MS Digital Network · Se former/, 'L’ancien pied de page dupliqué doit être supprimé.');

console.log('MSDN Membres V75 : pied de page unique, contraste public, vidéothèque, boutons et couleurs des abonnements : OK.');
