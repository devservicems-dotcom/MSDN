import fs from 'node:fs';
import assert from 'node:assert/strict';
const app = fs.readFileSync(new URL('../public/utilisateur/app.js', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../public/utilisateur/index.html', import.meta.url), 'utf8');
const statusPublish = fs.readFileSync(new URL('../server/status-publish.js', import.meta.url), 'utf8');
const statusCleanup = fs.readFileSync(new URL('../server/status-cleanup.js', import.meta.url), 'utf8');
const rules = JSON.parse(fs.readFileSync(new URL('../database.rules.json', import.meta.url), 'utf8')).rules.msdn.v3;

// Statuts : publication VIP, lecture, réactions, vues, réponses et expiration.
assert.match(app, /function statusCanPublish\(\)[\s\S]*hasActivePass\(\)/);
assert.match(app, /fetch\('\/fn\/status-publish'/);
assert.match(app, /data-page=\"Statuts\"/);
assert.match(app, /data-page=\"Statuts\"/);
assert.match(app, /\{\[user\.uid\]:liked\}/, 'Un unlike doit pouvoir enregistrer false plutôt que supprimer une valeur interdite.');
assert.match(app, /dmOpen\(owner,s\.ownerName/);
assert.match(app, /Réponse à ton statut/);
assert.match(app, /dmMessages\/'\+tid/);
assert.doesNotMatch(app, /statusReplies\/'\+owner\+'\/'\+id/, 'Les réponses de statuts doivent arriver dans la messagerie directe.');
assert.match(app, /msdn_status_seen_/);
const statusRule = rules.statuses.$owner.$id;
assert.match(rules.statuses['.read'], /auth != null/);
assert.match(statusRule['.validate'], /mediaUrl/);
assert.match(statusRule.likes.$viewer['.write'], /!newData\.exists\(\)/);
assert.match(rules.statusReplies.$owner.$statusId['.read'], /auth\.uid === \$owner/);

// Messagerie texte/vocale : toutes les routes sont sous DB_ROOT = msdn/v3.
assert.match(app, /const ref=\(database,path\)=>firebaseRef\(database,path==null\?DB_ROOT:`\$\{DB_ROOT\}\/\$\{String\(path\)/);
assert.match(app, /listen\('msdn\/v3\/dmInbox\/'\+user\.uid/);
assert.match(app, /ref\(db,'dmMessages\/'\+tid\)/);
assert.ok(rules.dmMessages && rules.dmInbox, 'Règles de messagerie absentes.');
assert.match(rules.dmMessages.$tid['.read'], /auth\.uid/);
assert.match(rules.dmInbox.$uid['.read'], /auth\.uid === \$uid/);

// Profil : chemin de conversion d’avatar défini et utilisé, avec cache-buster renouvelé.
assert.match(app, /async function avatarFromFile\(file\)/);
assert.match(app, /avatarUrl=await avatarFromFile\(photoFile\)/);
assert.ok(/app\.js\?v=\d{8}[\w-]*/.test(html), 'Le cache du client doit être renouvelé après le retrait des modules.');

// Régressions demandées : aucun statut dans l'accueil, fil dédié et création depuis le bouton +.
const homeMatch = app.match(/if\(page==='Accueil'\)return `([\s\S]*?)`;\s*if\(page==='Abonnement'\)/);
assert.ok(homeMatch, 'Le rendu Accueil doit être identifiable.');
assert.doesNotMatch(homeMatch[1], /statusStripHtml\(\)/, 'Le bandeau de statuts ne doit plus apparaître sur Accueil.');
assert.match(app, /function statusPageHtml\(\)[\s\S]*status-feed-intro[\s\S]*statusStripHtml\(\)/, 'Le fil public doit être dans la page Statuts.');
assert.match(app, /const actions=\[\['Statut','◉','Ajouter un statut'/, 'Le bouton + doit proposer Ajouter un statut.');
assert.match(app, /if\(dest==='Statut'\)\{openStatusComposer\(\);return\}/, 'Le raccourci Statut doit ouvrir le compositeur.');
assert.match(app, /Ne jamais réécrire une fiche déjà existante/, 'Les personnalisations du classement doivent être conservées.');

assert.equal(app.includes('cropStatusImage('), false, 'Le média original ne doit plus passer par un recadrage canvas.');
assert.match(app, /async function shareStatusMedia/);
assert.ok(app.includes('id="statusShare"'));
assert.ok(app.includes('id="statusDownload"'));
assert.ok(app.includes("uploadViaCloud('status',mediaType==='video'?'video':'image',file,uploadName"));
assert.match(app, /La photo originale est conservée en entier/);
assert.ok(html.includes('status-full-frame-v63.css'));
console.log('Statuts intégraux/partagés, fil public, bouton +, classement, réactions, messagerie, avatar et règles Firebase : OK');
