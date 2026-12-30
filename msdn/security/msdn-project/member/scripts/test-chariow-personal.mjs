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
const checkout = readFileSync(join(appRoot, 'server/chariow-checkout.js'), 'utf8');

for (const [label, ok] of [
  ['route personnelle exposée dans le Worker', router.includes("'my-chariow': h_my_chariow")],
  ['clé propre à chaque UID', server.includes('SECRET_PREFIX') && server.includes('`${SECRET_PREFIX}${uid}`')],
  ['lecture sécurisée de la clé personnelle', server.includes('secretStatus(app, secretName)')],
  ['chiffrement de la clé avant sauvegarde', server.includes('saveSecret(app, secretName, apiKey)')],
  ['pagination contrôlée de la boutique', server.includes('page < 10') && server.includes('per_page: "100"') && server.includes('pagination.next_cursor') && server.includes('pagination.has_more_pages')],
  ['formulaire API permettant ajout et remplacement de clé', ui.includes('Enregistrer et synchroniser') && ui.includes('Colle ta clé API Chariow') && ui.includes('pcToggleKey') && ui.includes('pcSync')],
  ['formulaire visible pour le fondateur et les membres', ui.includes('form.hidden=false') && !server.includes('if(owner)return')],
  ['catalogue public commun aux chemins réellement écoutés par les membres', server.includes('updates[`publicEbooks/${id}`]') && server.includes('updates[`publicConfig/ebooks/${id}`]') && server.includes('sellerUid: uid')],
  ['aucune obligation de permalink produit inventé', server.includes('Ne jamais fabriquer un lien produit') && !/!p\.url/.test(server)],
  ['synchronisation avec clé déjà enregistrée', server.includes('body.action !== "save" && body.action !== "sync"') && server.includes('readSecret(app, secretName)')],
  ['publication après validation de la clé', server.includes('publishCatalog(app, uid') && server.includes('listProducts(apiKey)')],
  ['catalogue public dans la base membre', server.includes('msdn/v3/publicEbooks/') && server.includes('msdn/v3/publicConfig/ebooks/')],
  ['paiement avec la clé du vendeur', checkout.includes('readSecret(app,`chariowUsers/${sellerUid}`)') && checkout.includes('catalog.sellerUid!==sellerUid')],
  ['aucun bouton Retirer sur les fiches E-books', !memberUi.includes('Retirer mon annonce') && !memberUi.includes('Retirer mon e-book')],
  ['formulaire API pour enregistrer ou remplacer la clé', memberUi.includes('Enregistrer et synchroniser')],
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
