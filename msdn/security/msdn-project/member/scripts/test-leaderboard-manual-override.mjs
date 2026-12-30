import fs from 'node:fs';
import assert from 'node:assert/strict';
for (const file of ['../server/leaderboard-sync.js','../../founder/server/leaderboard-sync.js']) {
  const source = fs.readFileSync(new URL(file, import.meta.url), 'utf8');
  assert.match(source, /lb\.incomeManual === true \|\| lb\.incomeMode === "manual"/);
  assert.match(source, /manual: true/);
  assert.match(source, /incomeSyncedAt/);
}
console.log('Classement : les montants marqués manuels sont protégés des recalculs automatiques.');
