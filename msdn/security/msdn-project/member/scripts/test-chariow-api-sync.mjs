import fs from 'node:fs';
import assert from 'node:assert/strict';
const worker=fs.readFileSync(new URL('../src/worker.js',import.meta.url),'utf8');
const handler=fs.readFileSync(new URL('../server/chariow-sales-sync.js',import.meta.url),'utf8');
const memberUi=new URL('../public/utilisateur/app.js',import.meta.url);
const founderUi=new URL('../public/fondateur/assets/js/app.js',import.meta.url);
const ui=fs.readFileSync(fs.existsSync(memberUi)?memberUi:founderUi,'utf8');
assert.match(worker,/chariow-sales-sync/); assert.match(handler,/\/sales\?/); assert.match(handler,/sales\.read/); assert.match(handler,/Authorization:\s*"Bearer/); assert.match(handler,/chariowApiSales/); assert.match(handler,/firebaseSaleKey/); assert.match(handler,/db\.ref\("msdn\/v3"\)\.update\(updates\)/); assert.doesNotMatch(handler,/\.transaction\(/); assert.match(handler,/archived:records\.length/); assert.match(handler,/Ne pas conserver ni renvoyer les coordonnées personnelles/); assert.match(handler,/req.method!=="POST"/); assert.match(handler,/aucun portefeuille|aucun solde/i); assert.doesNotMatch(worker,/chariow-pulse/); assert.doesNotMatch(ui,/Pulse ID|Signing secret|chariow-pulse/); assert.doesNotMatch(ui,/chariow-sales-sync/); console.log('Chariow REST sync checks passed');
