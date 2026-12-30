import assert from 'node:assert/strict';
import fs from 'node:fs';
const root = new URL('../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, root), 'utf8');
const app = read('public/utilisateur/app.js');
const html = read('public/utilisateur/index.html');
const css = read('public/utilisateur/ui-repair-v118.css');

// 1. La feuille V118 est chargée après V117.
assert.ok(html.indexOf('ui-repair-v118.css') > html.indexOf('ui-repair-v117.css'), 'V118 doit suivre V117');

// 2. Les fenêtres insérées dans <body> ne doivent jamais dépendre de #app.
assert.ok(app.includes('document.body.appendChild(box)'), 'fenêtres ajoutées à body');
assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ''), /#app[^{,]*\.(modal|msdn-modal|sheet|dialog|overlay)/, 'V118 : les fenêtres insérées dans body ne doivent pas dépendre de #app');

// 3. Le bouton de la réponse ne peut plus écraser le champ.
assert.match(css, /status-reply-form input\{[^}]*flex:1 1 0!important[^}]*min-width:0!important/);
assert.match(css, /status-reply-form button\{[^}]*flex:0 0 auto!important[^}]*width:auto!important/);

// 4. La feuille « Que souhaites-tu créer ? » passe au-dessus de la barre du bas et défile.
const nav = Number((read('public/utilisateur/ui-repair-v79.css').match(/mobile-bottom-nav\{z-index:(\d+)/) || [])[1]);
const sheet = Number((css.match(/msdn-create-overlay\{z-index:(\d+)/) || [])[1]);
assert.ok(sheet > nav, `overlay (${sheet}) doit dépasser la barre (${nav})`);
assert.match(css, /msdn-quick-actions[\s\S]*overflow-y:auto!important/);

// 5. Image = image, pas de lecteur audio ; libellés courts.
const viewer = app.slice(app.indexOf('async function openStatus'), app.indexOf('function isPartnerEntry'));
assert.ok(viewer.length > 500, 'visionneuse trouvée');
assert.doesNotMatch(viewer, /<audio/);
assert.match(app, /id="statusShare">Partager<\/button>|id=\\"statusShare\\">Partager<\/button>/);
console.log('MSDN V118 : fenêtres body, réponse de statut, feuille Créer, libellés : OK');
// V119 : support = WhatsApp uniquement ; barre Founder sans flex-basis figé.
const supp = app.slice(app.indexOf('function supportPage'), app.indexOf('<div class="faq">', app.indexOf('function supportPage')));
assert.doesNotMatch(supp, /Telegram|Voir mes paiements|Contacter le support|mailto:/);
assert.match(supp, /wa\.me/);
const fcss = fs.readFileSync(new URL('../founder/public/fondateur/assets/css/ui-repair-v119.css', root), 'utf8');
assert.match(fcss, /flex-basis: auto !important/);
assert.match(fs.readFileSync(new URL('../founder/public/fondateur/index.html', root), 'utf8'), /ui-repair-v119\.css/);
console.log('MSDN V119 : support WhatsApp seul, barre Founder : OK');
// V120 : aucun script publicitaire tiers non vérifié sur les pages publiques.
const pages = ['member/public/index.html','member/public/applications/index.html','member/public/produit/index.html','member/public/utilisateur/index.html','member/public/terms.html','founder/public/index.html','founder/public/terms.html'];
for (const p of pages) {
  const h = fs.readFileSync(new URL('../' + p, root), 'utf8');
  assert.doesNotMatch(h, /n6wxm\.com|vignette\.min\.js|MONETAG/i, p + ' : aucun script publicitaire tiers non vérifié');
}
assert.doesNotMatch(read('public/utilisateur/paiement.html'), /n6wxm/, 'aucune pub sur le suivi de paiement');
assert.doesNotMatch(read('public/privacy.html'), /vignette\.min\.js/, 'aucune pub sur la confidentialité (pas de gestionnaire de consentement vérifié)');
assert.match(css, /#toast[^}]*z-index:2147483647/);
console.log('MSDN V120 : retrait du script publicitaire tiers, toast au premier plan : OK');
assert.match(css, /status-viewer-modal\{width:100%!important;max-width:100vw!important/);
console.log('MSDN V121 : visionneuse bornée à la largeur de l’écran : OK');
