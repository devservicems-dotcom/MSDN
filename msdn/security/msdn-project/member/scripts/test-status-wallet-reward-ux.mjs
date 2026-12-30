import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = path => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
const app = read('../public/utilisateur/app.js');
const html = read('../public/utilisateur/index.html');
const css = read('../public/utilisateur/status-full-frame-v63.css');

assert.ok(app.includes('status-thumb-image'), 'Miniatures photo de statut absentes.');
assert.ok(app.includes('status-thumb-video'), 'Miniatures vidéo de statut absentes.');
assert.ok(app.includes('image/gif'), 'Le sélecteur ne prend pas en charge les GIF.');
assert.ok(app.includes("page==='Portefeuille'"), 'Portefeuille absent de la navigation mobile.');
assert.ok(app.includes("data-page=\"Portefeuille\"") || app.includes("page==='Portefeuille'"), 'Lien Portefeuille absent.');
assert.ok(app.includes('function lbHome()') && app.includes('lbList()'), 'L’aperçu des récompenses/classement doit afficher le top 3.');
assert.ok(app.includes('function lbPage()') && app.includes('lbList()'), 'La page du classement doit afficher uniquement le top 3.');
assert.ok(app.includes("'E-books':1"), 'E-books doit être accessible au Pass Starter.');
assert.ok(app.includes("'Marketplace':1"), 'Marketplace doit être accessible au Pass Starter.');
assert.ok(app.includes('memberRank()>=2?') && app.includes('<form id="productForm"'), 'Le formulaire de publication Marketplace doit rester VIP.');
assert.ok(app.includes("if(memberRank()<2)return notify('Le Pass VIP actif est requis pour publier un produit Marketplace"), 'La publication Marketplace doit être refusée aux Starter.');
assert.ok(app.includes("if(memberRank()<2)return notify('Le Pass VIP actif est requis pour ajouter un e-book"), 'L’ajout d’e-book doit être refusé aux Starter.');
assert.ok(css.includes('status-thumb-image') && css.includes('status-thumb-video'), 'Styles des miniatures absents.');
assert.ok(css.includes('object-fit:contain!important'), 'Le média original doit rester entièrement visible.');
assert.ok(html.includes('animations-v62.css') && html.includes('status-full-frame-v63.css'), 'Les feuilles de style doivent être chargées.');
assert.ok(/app\.js\?v=\d{8}[\w-]*/.test(html), 'Le cache app.js doit être renouvelé.');

assert.ok(app.includes('data-ai-tip'), 'Les choix rapides IA doivent être visibles.');
assert.ok(app.includes('Que veux-tu faire ?'), 'Le Studio IA doit être compact.');
assert.ok(app.includes("fetch('/fn/status-delete'"), 'La suppression doit passer par le serveur sécurisé.');
assert.ok(app.includes('Le serveur IA met trop de temps'), 'Le délai IA doit être signalé clairement.');
assert.ok(app.includes('limitToLast(3)'), 'Le classement ne doit charger que les trois premiers.');
console.log('MSDN member UX: statuts photo/vidéo/GIF, lecteur intégral, Portefeuille, classement et droits Starter/VIP : OK');
