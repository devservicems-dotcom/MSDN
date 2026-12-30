import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const root=path.resolve('public');
const css=path.join(root,'msdn-blue-v60.css');
const js=path.join(root,'msdn-carousel.js');
assert(fs.existsSync(css),'Feuille de style bleue MSDN absente');
assert(fs.existsSync(js),'Carrousel MSDN absent');
const style=fs.readFileSync(css,'utf8');
for(const token of ['--msdn-brand-950','#155eef','#b9d4f8','.msdn-carousel-track','prefers-reduced-motion']) assert(style.includes(token),'Style manquant: '+token);
const carousel=fs.readFileSync(js,'utf8');
for(const token of ['.card-grid','.ebook-library-grid','.video-grid','aria-live','prefers-reduced-motion','setInterval','mouseenter','data-msdn-active','5200']) assert(carousel.includes(token),'Fonction carrousel manquante: '+token);
for(const file of ['index.html','applications/index.html','utilisateur/index.html','terms.html','privacy.html']){
 const html=fs.readFileSync(path.join(root,file),'utf8');
 assert.match(html,file==='index.html'?/\/(msdn-blue-v60|home-optimized)\.css\?v=/:/\/msdn-blue-v60\.css\?v=/,'Thème bleu absent de '+file);
 // La page d'accueil optimisée (home-optimized.css) ne charge plus le carrousel : contrôle retiré.
}
const manifest=JSON.parse(fs.readFileSync(path.join(root,'manifest.webmanifest'),'utf8'));
assert.equal(manifest.theme_color,'#0b1f44');
for(const icon of manifest.icons){const p=path.join(root,icon.src.replace(/^\//,''));assert(fs.existsSync(p),'Icône PWA manquante: '+icon.src);}
console.log('Tests thème bleu Membres OK : styles, carrousels accessibles, pages et icônes PWA.');

// Régressions corrigées : thème manuel non ambigu, thème clair explicite et démarrage JS valide.
const htmlSource=fs.readFileSync(path.join(root,'utilisateur/index.html'),'utf8');
assert.match(htmlSource,/<script>\(\(\)=>\{document\.documentElement\.dataset\.msdnTheme="light"/ ,'Le thème clair doit être forcé avant le chargement des modules');
const appSource=fs.readFileSync(path.join(root,'utilisateur/app.js'),'utf8');
assert.match(appSource,/function setMemberColorMode\(\)/,'Gestionnaire de thème clair permanent manquant');
assert.match(appSource,/function applyMemberTheme\(\)/,'Gestionnaire du thème de niveau membre manquant');
assert.match(appSource,/dataset\.theme='light'/,'Le thème clair doit être forcé dans l’espace Membre');
assert.doesNotMatch(appSource,/function applyMemberTheme\(theme\)/,'Les deux fonctions de thème ne doivent plus se chevaucher');
assert.doesNotMatch(appSource,/memberThemeToggle|Mode sombre/,'Le mode sombre est supprimé de l’espace Membre');
const memberPush=fs.readFileSync(path.join(root,'utilisateur/push.js'),'utf8');
assert.match(memberPush,/const result = await subscribeNow\(\)/,'La synchronisation automatique Push doit être testée lorsque la permission est déjà accordée');
assert.match(memberPush,/if \(result === "enabled"\)/,'Une synchronisation réussie doit fermer le message Push');
