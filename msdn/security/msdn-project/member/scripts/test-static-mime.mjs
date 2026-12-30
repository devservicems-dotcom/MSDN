import assert from 'node:assert/strict';
import fs from 'node:fs';

for (const file of ['../src/worker.js', '../../founder/src/worker.js']) {
  const source = fs.readFileSync(new URL(file, import.meta.url), 'utf8');
  assert.match(source, /ASSET_TYPES/);
  assert.match(source, /text\/javascript; charset=utf-8/);
  assert.match(source, /serveAsset\(request, env\)/);
}
console.log('Types MIME des modules statiques membre et fondateur : OK');
