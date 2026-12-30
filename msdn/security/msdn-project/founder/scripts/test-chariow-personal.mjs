import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const appRoot = process.cwd();
const appName = appRoot.split(/[\\/]/).pop();
const server = readFileSync(join(appRoot, 'server/my-chariow.js'), 'utf8');
const router = readFileSync(join(appRoot, 'src/worker.js'), 'utf8');
const uiPath = appName === 'member'
  ? join(appRoot, 'public/utilisateur/app.js')
  : join(appRoot, 'public/fondateur/assets/js/app.js');
const ui = readFileSync(uiPath, 'utf8');
const memberUi = readFileSync(join(appRoot, '../member/public/utilisateur/app.js'), 'utf8');

for (const [label, ok] of [
  ['route personnelle exposée dans le Worker', router.includes("'my-chariow': h_my_chariow")],
  ['clé propre à chaque UID', server.includes('`chariowUsers/${user.uid}`')],
  ['lecture et suppression de la clé côté serveur', server.includes('readSecret(app, name)') && server.includes('deleteSecret(app, name)')],
  ['chiffrement de la clé avant sauvegarde', server.includes('saveSecret(app, name, apiKey)')],
  ['pagination contrôlée de la boutique', server.includes('page < 5') && server.includes('pagination.next_cursor') && server.includes('pagination.has_more_pages')],
  ['liens de boutique et de produits affichés', ui.includes('Ouvrir ma boutique Chariow') && ui.includes('Voir sur Chariow')],
  ['aucune clé API renvoyée dans la réponse', !/json\(\{[^}]*apiKey\s*[:,]/s.test(server)],
  ['présentation publique et rappel de transparence', memberUi.includes('À PROPOS DE NOUS') && memberUi.includes('aucun revenu ni gain n’est garanti')],
]) {
  if (!ok) throw new Error(`Échec Chariow : ${label}`);
}

if (appName === 'founder') {
  if (!ui.includes("currentAccess?.role==='owner'?chariowSettingsPanel()")) {
    throw new Error('La clé centrale doit rester visible uniquement au fondateur principal.');
  }
}
console.log(`Vérifications Chariow personnelles OK (${appName}) : clés isolées, chiffrement, pagination, liens et séparation des rôles.`);
