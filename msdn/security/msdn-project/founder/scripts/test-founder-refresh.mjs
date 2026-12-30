import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve('public');
const app = fs.readFileSync(path.join(root, 'fondateur/assets/js/app.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'fondateur/assets/css/app.css'), 'utf8');
const html = fs.readFileSync(path.join(root, 'fondateur/index.html'), 'utf8');

const navStart = app.indexOf('const navGroups = [');
const navEnd = app.indexOf('\n];', navStart);
assert(navStart >= 0 && navEnd > navStart, 'Déclaration des rubriques introuvable');
const navBlock = app.slice(navStart, navEnd);
const routes = [...navBlock.matchAll(/\[\s*'([^']+)'\s*,\s*'[^']+'/g)].map(match => match[1]);
assert(routes.length >= 48, 'Le menu doit conserver au moins les 48 rubriques fonctionnelles attendues');
assert.equal(new Set(routes).size, routes.length, 'Une rubrique est déclarée plusieurs fois');

const hintsStart = app.indexOf('const routeHints = {');
const hintsEnd = app.indexOf('\n};', hintsStart);
assert(hintsStart >= 0 && hintsEnd > hintsStart, 'Descriptions courtes des rubriques absentes');
const hintsBlock = app.slice(hintsStart, hintsEnd);
const hints = new Map([...hintsBlock.matchAll(/(?:'([^']+)'|([A-Za-z_$][\w$-]*))\s*:\s*'([^']+)'/g)]
  .map(match => [match[1] || match[2], match[3]]));
for (const route of routes) {
  assert(hints.has(route), 'Rubrique sans fonction affichée : ' + route);
  assert(hints.get(route).trim().split(/\s+/).length <= 2, 'Libellé trop long : ' + route);
}
assert(app.includes('class="nav-copy"') && app.includes('class="nav-hint"'), 'Le menu ne montre pas la fonction de la page');
// Depuis la passe « Simple 2027 » : plus de message à chaque ouverture de page, le titre suffit.
assert(app.includes('showToast(') && !app.includes('· Ouverte'), 'Le message répété à chaque ouverture de page doit rester supprimé');

const artStart = app.indexOf('const pageArtSymbols = {');
const artEnd = app.indexOf('\n  };', artStart);
assert(artStart >= 0 && artEnd > artStart, 'Illustrations spécifiques des rubriques absentes');
const artBlock = app.slice(artStart, artEnd);
const artSymbols = new Map([...artBlock.matchAll(/(?:'([^']+)'|([A-Za-z_$][\w$-]*))\s*:\s*'([^']+)'/g)]
  .map(match => [match[1] || match[2], match[3]]));
for (const route of routes) assert(artSymbols.has(route), 'Illustration spécifique absente : ' + route);
assert.equal(new Set(artSymbols.values()).size, routes.length, 'Deux rubriques partagent le même symbole d’illustration');

const formIds = [...app.matchAll(/<form\b[^>]*\bid=["']([^"']+)["']/g)].map(match => match[1]);
assert.equal(new Set(formIds).size, formIds.length, 'Un identifiant de formulaire est réutilisé dans plusieurs modèles');
assert(css.includes('#page-content button,#page-content .btn,#page-content .small-btn{min-height:44px'), 'Les boutons du portail doivent mesurer au moins 44 px');

assert(app.includes("showToast('Clé Chariow supprimée.'"), 'La suppression Chariow ne confirme pas son résultat');
assert(app.includes("showToast('Compte Cloudinary supprimé.'"), 'La suppression Cloudinary ne confirme pas son résultat');

for (const token of ['FOUNDER CENTER V7', '.nav-hint', '.nav-copy', '.sidebar{width:248px', 'prefers-reduced-motion', ':root[data-theme="dark"]']) {
  assert(css.includes(token), 'Élément du nouveau thème absent : ' + token);
}
assert(css.includes('@media(max-width:900px){\n  .sidebar{z-index:50}'), 'La sidebar mobile doit rester au-dessus du voile d’assombrissement');
assert(html.includes('id="toast-root"') && html.includes('aria-live="polite"'), 'Conteneur de notification accessible absent');
console.log(`Founder refresh OK : ${routes.length} rubriques, illustrations distinctes, formulaires sans ID dupliqué, notifications et boutons tactiles vérifiés.`);
