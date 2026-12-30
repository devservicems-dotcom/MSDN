import fs from 'node:fs';
import assert from 'node:assert/strict';
const member = fs.readFileSync(new URL('../public/utilisateur/app.js', import.meta.url), 'utf8');
const memberHtml = fs.readFileSync(new URL('../public/utilisateur/index.html', import.meta.url), 'utf8');
const founderTaskApi = fs.readFileSync(new URL('../../founder/server/member-tasks.js', import.meta.url), 'utf8');
const founderWorker = fs.readFileSync(new URL('../../founder/src/worker.js', import.meta.url), 'utf8');

// Founder writes the same canonical mission to both paths used by member feed and proof validation.
assert.match(founderTaskApi, /\$\{DB_ROOT\}\/publicTasks\/\$\{id\}/);
assert.match(founderTaskApi, /\$\{DB_ROOT\}\/publicConfig\/tasks\/\$\{id\}/);
assert.match(founderTaskApi, /status === "published" && isNew/);
assert.match(founderWorker, /'member-tasks': h_member_tasks/);

// Member listens to both paths and merges without losing IDs.
assert.match(member, /listen\('msdn\/v3\/publicConfig\/tasks'/);
assert.match(member, /listen\('msdn\/v3\/publicTasks'/);
assert.match(member, /function mergeTaskCollections\(/);

// Newly published missions are immediately eligible; no 24-hour visibility delay.
const page = member.match(/function tasksPage\(\)\{([\s\S]*?)\n?\}/)?.[1] || '';
assert.ok(page, 'La page des missions doit être présente.');
assert.doesNotMatch(page, /86400000|createdAt\s*\|\|\s*0/, 'Une mission publiée ne doit pas être cachée pendant 24 heures.');
assert.match(page, /isTaskAvailableForUser\(t,now\)/);
assert.match(member, /function isTaskAvailableForUser\(t,now=Date\.now\(\)\)[\s\S]*audienceVisible\(t,'users'\)[\s\S]*campWindowOpen\(t\)/);
assert.match(member, /function taskCycle\(t,now=Date\.now\(\)\)/);
assert.match(member, /repeatEveryHours/);
assert.match(memberHtml, /app\.js\?v=[^\"']+/);
console.log('Synchronisation missions Fondateur → Utilisateur : OK (chemins Firebase, route API, écoute temps réel, publication immédiate).');
