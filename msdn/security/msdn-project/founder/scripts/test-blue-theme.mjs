import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const root=path.resolve('public');
const css=path.join(root,'msdn-founder-blue-v60.css');
const js=path.join(root,'msdn-carousel.js');
assert(fs.existsSync(css),'Thème bleu Fondateur absent');
assert(fs.existsSync(js),'Carrousel Fondateur absent');
const style=fs.readFileSync(css,'utf8');
for(const token of ['--navy:#0b1f44','#155eef','#b9d4f8','.msdn-carousel-track','prefers-reduced-motion']) assert(style.includes(token),'Style manquant: '+token);
const html=fs.readFileSync(path.join(root,'fondateur/index.html'),'utf8');
assert(html.includes('/msdn-founder-blue-v60.css?v=20261103-blue60'),'Feuille bleue non chargée');
assert(html.includes('/msdn-carousel.js?v=20261103-blue60'),'Carrousel non chargé');
const manifest=JSON.parse(fs.readFileSync(path.join(root,'fondateur/manifest.webmanifest'),'utf8'));
assert.equal(manifest.theme_color,'#0b1f44');
for(const icon of manifest.icons){const p=path.join(root,icon.src.replace(/^\//,''));assert(fs.existsSync(p),'Icône PWA manquante: '+icon.src);}
console.log('Tests thème bleu Fondateur OK : styles, carrousels accessibles, PWA et icônes.');
