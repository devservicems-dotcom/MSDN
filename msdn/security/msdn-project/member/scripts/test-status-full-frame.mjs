import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = path => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
const app = read('../public/utilisateur/app.js');
const html = read('../public/utilisateur/index.html');
const css = read('../public/utilisateur/status-full-frame-v63.css');

assert.match(app, /function openStatusComposer\(\)/);
assert.match(app, /const uploadName=/);
assert.match(app, /uploadViaCloud\('status',[\s\S]{0,140}file,uploadName/);
assert.doesNotMatch(app, /cropStatusImage\(/, 'Le média original ne doit plus passer par un recadrage canvas.');
assert.doesNotMatch(app, /canvas\.width\s*=\s*1080/);
assert.doesNotMatch(app, /recadre-9x16/);
assert.match(app, /La photo originale est conservée en entier/);
assert.match(app, /<img class="status-media"/);
assert.match(app, /status-thumb-image/);
assert.match(app, /status-thumb-video/);
assert.match(app, /image\/gif/);
assert.match(html, /status-full-frame-v63\.css/);
assert.match(html, /app\.js\?v=\d{8}[\w-]*/);
assert.match(css, /object-fit:contain!important/);
assert.match(css, /max-height:min\(62dvh,680px\)!important/);
assert.match(css, /WhatsApp-style full-screen status viewer/);
assert.match(css, /width:100vw!important;max-width:none!important/);
assert.match(css, /object-fit:contain!important;object-position:center center!important/);
assert.match(html, /whatsapp-fullscreen-v67/);

console.log('Statuts MSDN : fichier photo original conservé, paysage/portrait affiché intégralement et règles responsive : OK.');
