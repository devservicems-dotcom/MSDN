// Une tâche sans tarif à la vue ne doit plus exiger de nombre de vues (bug du 20 nov. 2026).
import assert from 'node:assert/strict';
import fs from 'node:fs';
const srv = fs.readFileSync('server/task-submission.js', 'utf8');
assert.match(srv, /if \(Number\(task\.perView\) > 0\) \{/, 'vues exigées seulement pour une tâche à la vue');
assert.doesNotMatch(srv, /Number\(task\.perView\) > 0 \|\| ratePerView/, 'plus de condition toujours vraie via ratePerView');
const app = fs.readFileSync('public/utilisateur/app.js', 'utf8');
assert.match(app, /\$\{!vidMode\(t\)&&perViewOf\(t\)\?/, 'champ vues affiché aussi en mode photo pour une tâche à la vue');
console.log('test-task-views-rule: OK');
