import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = p => fs.readFileSync(p, 'utf8');
const html = read('public/fondateur/index.html');
const app = read('public/fondateur/assets/js/app.js');
const css = read('public/fondateur/assets/css/ui-polish-v72.css');

assert.match(html, /ui-polish-v72\.css\?v=/, 'Le patch V72 doit être chargé.');
assert.ok(html.indexOf('ui-polish-v72.css') > html.indexOf('ui-polish-v71.css'), 'Le patch V72 doit suivre V71.');
assert.match(app, /class="panel chariow-integration-panel" id="personalChariow"/, 'Le panneau Chariow doit avoir un point d’ancrage de style dédié.');
assert.match(app, /class="panel chariow-sales-panel"/, 'La zone de synchronisation des ventes doit être identifiable.');
for (const theme of ['light', 'dark']) assert.ok(css.includes(`:root[data-theme="${theme}"]`), `Le thème Fondateur ${theme} doit être couvert.`);
assert.match(css, /#pcStatus/, 'Le statut de connexion Chariow doit recevoir un contraste garanti.');
assert.match(css, /#pcProducts article/, 'Les cartes de produits synchronisés doivent être adaptées au thème.');
assert.match(css, /#pcApiSales article/, 'Les ventes synchronisées doivent être adaptées au thème.');
assert.match(css, /@media\(max-width:650px\)/, 'Les actions doivent se réorganiser sur mobile.');

console.log('MSDN Founder V72 : intégration Chariow, textes, cartes de produits/ventes et boutons mobiles : OK.');
