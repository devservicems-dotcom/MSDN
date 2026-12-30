import assert from 'node:assert/strict';
import fs from 'node:fs';

const ui = fs.readFileSync(new URL('../public/utilisateur/app.js', import.meta.url), 'utf8');
const download = fs.readFileSync(new URL('../server/ebook-download.js', import.meta.url), 'utf8');
const worker = fs.readFileSync(new URL('../src/worker.js', import.meta.url), 'utf8');

assert.match(ui, /setPersistence\(auth,browserLocalPersistence\)/, 'la session Firebase doit rester active sur Android');
assert.match(ui, /name="passwordConfirm"/, 'le formulaire doit confirmer le mot de passe');
assert.match(ui, /password!==passwordConfirm/, 'les mots de passe doivent être comparés avant création');
assert.ok(ui.includes("set(ref(db,'users/'+cr.user.uid),memberData)"), 'le profil complet doit être enregistré en base');
assert.match(download, /verifyIdToken\(token, true\)/, 'le téléchargement doit vérifier le token Firebase côté serveur');
assert.match(download, /email_verified !== true/, 'un compte non vérifié ne doit pas télécharger');
assert.match(download, /content-disposition/, 'le téléchargement doit être livré comme fichier');
assert.match(worker, /'ebook-download': h_ebook_download/, 'le téléchargement doit passer par le Worker Cloudflare');
console.log('Auth et téléchargement Cloudflare : OK');
