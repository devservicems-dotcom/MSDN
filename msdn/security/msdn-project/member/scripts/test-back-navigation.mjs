// Bouton Retour de l'Espace Membres : chaque écran crée une entrée d'historique, Retour revient à l'écran
// précédent sans recharger l'application ni forcer l'Accueil, et les saisies sont conservées.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const s = readFileSync('public/utilisateur/app.js', 'utf8');
assert.ok(!/for\(let i=0;i<3;i\+\+\)history\.pushState/.test(s), "plus d'entrées d'historique factices à la connexion");
assert.ok(!s.includes("history.pushState({msdnPrivate:true}"), "Retour ne ré-empile plus un état factice");
assert.match(s, /function msdnHistTrack\(\)\{if\(!user\|\|!profileReady\|\|page===_histPage\)return;/, "suivi des écrans");
assert.match(s, /history\.pushState\(st,'',location\.href\)/, "un écran = une entrée d'historique");
assert.match(s, /function dashboardNow\(\)\{if\(!profileReady\)return;msdnHistTrack\(\);/, "suivi appelé à chaque rendu");
assert.match(s, /page='Portefeuille';\n  msdnHistTrack\(\);/, "le rendu direct du Portefeuille est suivi aussi");
const pop = s.match(/window\.addEventListener\('popstate',e=>\{[^\n]+/)?.[0] || '';
assert.ok(pop.includes("st.msdnPage!==page") && pop.includes("page=st.msdnPage"), "Retour restaure l'écran précédent");
assert.ok(!/page!=='Accueil'&&profileReady\)\{page='Accueil'/.test(pop), "Retour ne force plus l'Accueil");
assert.ok(pop.includes("st.msdnAuth") && pop.includes("landing()"), "Retour depuis la connexion revient à l'entrée de l'espace");
assert.match(s, /function msdnDraftSave\(p\)/); assert.match(s, /function msdnDraftRestore\(p\)/);
assert.ok(/\['password','file'/.test(s), "les mots de passe ne sont jamais mémorisés");
assert.ok(!s.includes("history.replaceState(null,''"), "les nettoyages d'URL conservent l'état d'historique");
console.log('Navigation Retour : historique par écran, pas de retour forcé à l’Accueil, saisies conservées : OK.');
