import assert from 'node:assert/strict';
import fs from 'node:fs';

const app = fs.readFileSync('public/utilisateur/app.js', 'utf8');
const css = fs.readFileSync('public/utilisateur/accueil-compact-20261210.css', 'utf8');
const page = fs.readFileSync('public/utilisateur/index.html', 'utf8');

assert.match(app, /<form id="partnerApplicationForm" class="form-grid">/, 'Le formulaire ciblé de candidature Partenaire doit exister.');
assert.match(css, /#app #pageContent #partnerApplicationForm>label\{[^}]*color:#fff!important/, 'Les libellés doivent être blancs sur le fond bleu.');
assert.match(css, /#app #pageContent #partnerApplicationForm>label\{[^}]*text-shadow:/, 'Les libellés reçoivent une ombre légère pour renforcer leur lisibilité.');
assert.match(css, /#app #pageContent:has\(#partnerApplicationForm\)\{padding-bottom:calc\(240px \+ env\(safe-area-inset-bottom,0px\)\)!important/, 'Le formulaire peut défiler entièrement au-dessus de la navigation fixe.');
assert.match(page, /accueil-compact-20261210\.css\?v=4/, 'La nouvelle feuille CSS est chargée sans l’ancien cache mobile.');

console.log('Formulaire Partenaire mobile : contraste des libellés et espace de défilement : OK.');
