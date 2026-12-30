import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync } from 'node:fs';

const app = readFileSync(new URL('../public/utilisateur/app.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../public/utilisateur/index.html', import.meta.url), 'utf8');
const start = app.indexOf('function taskTutorialHtml()');
const end = app.indexOf('\nfunction tasksPage()', start);
assert.ok(start >= 0 && end > start, 'Le lecteur du tutoriel doit être ajouté à l’onglet Tâches.');
const tutorial = app.slice(start, end);
assert.match(tutorial, /tutoriel-taches-30s\.mp4/);
assert.match(tutorial, /controls playsinline preload="metadata"/);
assert.doesNotMatch(tutorial, /autoplay/);
assert.match(tutorial, /30 s/);
assert.match(tutorial, /capture photo obligatoire/);
assert.match(app, /30 secondes conseillées, 200 Mo maximum/);
assert.match(app, /Ajoute la vidéo d’écran/);
assert.match(app, /lien de ta vidéo TikTok/);
assert.match(app, /function taskCycle/);
assert.match(app, /répétition toutes les 24 h/);
assert.match(app, /taskClose/);
assert.match(app, /taskBack/);
const styles = readFileSync(new URL('../public/utilisateur/styles.css', import.meta.url), 'utf8');
assert.match(styles, /task-page-toolbar/);
const submission = readFileSync(new URL('../server/task-submission.js', import.meta.url), 'utf8');
assert.match(submission, /repeatEveryHours/);
assert.match(submission, /cycleIndex/);
assert.match(html, /app\.js\?v=[^\"']+/);
assert.match(html, /styles\.css\?v=\d{8}-[\w-]+/); // la version change à chaque livraison : on vérifie sa présence, pas sa valeur

const video = new URL('../public/utilisateur/media/tutoriel-taches-30s.mp4', import.meta.url);
const poster = new URL('../public/utilisateur/media/tutoriel-taches-30s-poster.jpg', import.meta.url);
assert.ok(existsSync(video), 'Le MP4 final doit être livré dans les assets statiques Membres.');
assert.ok(statSync(video).size > 100_000, 'Le MP4 ne doit pas être vide ni un placeholder.');
assert.ok(existsSync(poster), 'Le lecteur doit disposer de son image d’aperçu.');
console.log('Test tutoriel tâches OK : lecteur, cache, consignes et assets présents.');
