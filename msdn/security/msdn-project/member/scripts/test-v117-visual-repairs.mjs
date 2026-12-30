import assert from 'node:assert/strict';
import fs from 'node:fs';

const root = new URL('../', import.meta.url);
const app = fs.readFileSync(new URL('public/utilisateur/app.js', root), 'utf8');
const css = fs.readFileSync(new URL('public/utilisateur/ui-repair-v117.css', root), 'utf8');

// Une image est rendue comme image, sans balise audio ni branche d’attente sonore.
assert.match(app, /s\.mediaType==='video'\?`<video[^`]+`:`<img class="status-media"/);
assert.doesNotMatch(app, /mediaType===['"]audio['"]|<audio[^>]*status-media/);
assert.match(app, /const video=box\.querySelector\('video'\)/);

// Le formulaire reste utilisable sur un écran étroit.
assert.match(css, /\.status-reply-form\{display:flex!important/);
assert.match(css, /\.status-reply-form input\{display:block!important;flex:1 1 auto!important/);
assert.match(css, /\.status-reply-form \.btn\{flex:0 0 auto!important;min-width:108px!important/);

// Contraste et titres sans césure artificielle.
assert.match(css, /formations-welcome[\s\S]*color:#0b1f44!important/);
assert.match(css, /formation-card \.mc-title[\s\S]*word-break:normal!important;hyphens:none!important/);
assert.match(css, /card-grid\{grid-template-columns:minmax\(0,1fr\)!important/);

// La navigation fixe ne recouvre pas le contenu final.
assert.match(css, /main-inner\{padding-bottom:calc\(132px \+ env\(safe-area-inset-bottom,0px\)\)!important/);
console.log('MSDN V117 : statut image sans audio, formulaire mobile, contraste Formations, cartes mono-colonne et marge basse : OK');
