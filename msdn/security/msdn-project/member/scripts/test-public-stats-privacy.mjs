import assert from 'node:assert/strict';
import fs from 'node:fs';
import { publicLeaderboardRows } from '../server/_public-stats.js';

const rows = publicLeaderboardRows({
  memberA: { name: 'Visible A', country: 'Niger', income: 9000, avatar: 'https://cdn.example/a.png' },
  memberB: { name: 'Opted out B', country: 'Niger', income: 12000 },
  memberC: { name: 'Visible C', country: 'Niger', income: 7000 },
  malformed: null,
}, { memberB: true }, 10);
assert.deepEqual(rows.map(x => x.name), ['Visible A', 'Visible C']);
assert.equal(rows.some(x => x.name === 'Opted out B'), false, 'un membre qui quitte le classement ne doit plus être exposé');
assert.equal(rows[0].income, 9000);
assert.equal(rows[0].avatar, 'https://cdn.example/a.png');

for (const file of ['../database.rules.json', '../../founder/database.rules.json']) {
  const rules = JSON.parse(fs.readFileSync(new URL(file, import.meta.url), 'utf8'));
  const optOutRule = rules.rules.msdn['v3'].leaderboardOptOut['$uid'];
  assert.equal(optOutRule['.read'], 'auth != null && auth.uid === $uid');
  assert.equal(optOutRule['.write'], 'auth != null && auth.uid === $uid && (!newData.exists() || newData.val() === true)');
}

for (const file of ['../server/public-stats.js', '../../founder/server/public-stats.js']) {
  const source = fs.readFileSync(new URL(file, import.meta.url), 'utf8');
  assert.match(source, /leaderboardOptOut/);
  assert.match(source, /limitToLast\(100\)/);
  assert.match(source, /publicLeaderboardRows\(lb\.val\(\) \|\| \{\}, optOut\.val\(\) \|\| \{\}, 10\)/);
}
console.log('Confidentialité classement : les membres ayant choisi de quitter le classement sont exclus des réponses publiques.');
