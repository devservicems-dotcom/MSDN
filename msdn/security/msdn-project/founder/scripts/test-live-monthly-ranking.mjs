import assert from 'node:assert/strict';
import { buildLiveCreatorRanking } from '../server/founder/live-ranking.mjs';

const now = Date.UTC(2026, 11, 22, 12, 0, 0);
const ranking = buildLiveCreatorRanking(
  {
    liveA: { hostUid: 'host-a', hostName: 'Créateur A' },
    liveB: { hostUid: 'host-a', hostName: 'Créateur A' },
    liveC: { hostUid: 'host-b', hostName: 'Créateur B' },
  },
  {
    liveA: {
      gift1: { hostUid: 'host-a', hostGain: 70, createdAt: Date.UTC(2026, 11, 2) },
      gift2: { hostUid: 'host-a', hostGain: 120, createdAt: Date.UTC(2026, 11, 3) },
    },
    liveB: { gift3: { hostUid: 'host-a', hostGain: 30, createdAt: Date.UTC(2026, 11, 4) } },
    liveC: {
      gift4: { hostUid: 'host-b', hostGain: 500, createdAt: Date.UTC(2026, 11, 5) },
      old: { hostUid: 'host-b', hostGain: 900, createdAt: Date.UTC(2026, 10, 29) },
      future: { hostUid: 'host-b', hostGain: 900, createdAt: Date.UTC(2026, 11, 23) },
    },
  },
  now,
);
assert.equal(ranking.length, 2);
assert.equal(ranking[0].uid, 'host-b');
assert.equal(ranking[0].earnings, 500, 'old and future gifts must not count');
assert.equal(ranking[1].uid, 'host-a');
assert.equal(ranking[1].earnings, 220);
assert.equal(ranking[1].gifts, 3);
assert.equal(ranking[1].liveCount, 2);
console.log('Classement mensuel des créateurs Live : OK.');
