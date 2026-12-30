import assert from 'node:assert/strict';
import fs from 'node:fs';
const read = path => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
const compact = read('../public/utilisateur/accueil-compact-20261210.css');
const base = read('../public/utilisateur/styles.css');
const page = read('../public/utilisateur/index.html');
const app = read('../public/utilisateur/app.js');

assert.match(compact, /#app \.hm-grid\{[^}]*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)!important/, 'Les tuiles doivent être alignées en deux colonnes sur mobile.');
assert.match(compact, /#app \.hm-grid \.hm-c\{[^}]*min-height:154px!important/, 'Les tuiles doivent retrouver une taille généreuse.');
assert.match(base, /\.hm-grid\{[^}]*grid-template-columns:1fr 1fr/, 'La grille d’origine à deux colonnes doit être disponible.');
assert.match(base, /\.hm-c\{[^}]*min-height:118px/, 'Les tuiles gardent la hauteur et le confort précédents.');
assert.match(base, /\.hm-c small\{[^}]*font-size:12px/, 'Les descriptions courtes des tuiles doivent rester visibles.');
assert.match(compact, /\.bal-card\{/, 'Le style récent de la carte de solde est conservé.');
assert.match(compact, /#app #pageContent \.hm-hello\{[^}]*linear-gradient/, 'La carte nom/Pass reçoit un fond clair premium.');
assert.match(compact, /#app #pageContent \.hm-hello b\{[^}]*color:#0b1f44!important/, 'Le nom conserve un contraste élevé sur la carte claire.');
assert.match(compact, /#app #pageContent \.hm-hello small\{[^}]*color:#344f73!important/, 'Le texte secondaire conserve un contraste élevé.');
assert.match(compact, /#app #pageContent:has\(\.hm-grid\)\{[^}]*padding-bottom:calc\(240px \+ env\(safe-area-inset-bottom,0px\)\)!important/, 'La dernière rangée peut défiler au-dessus de la navigation fixe.');
assert.match(compact, /#app \.partner-center \.pc-stats>div\{[^}]*min-height:112px/, 'Les cartes statistiques Partenaire restent grandes et alignées.');
assert.match(app, /<section class="hm-grid"><button class="hm-c hm-formation"/, 'Formations devient l’une des tuiles partagées de la grille.');
assert.match(page, /accueil-compact-20261210\.css\?v=4/, 'Le cache CSS est renouvelé pour les téléphones.');
assert.match(page, /app\.js\?v=20261226-web-builder/, 'Le cache JavaScript est renouvelé pour le parcours paiement corrigé.');

console.log('Accueil : six grandes tuiles en deux colonnes, carte nom/Pass contrastée et défilable, cartes Partenaire agrandies.');
