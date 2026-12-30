import assert from 'node:assert/strict';
import { runGrowthCron } from '../src/growth-cron.js';

const calls = [];
const db = {
  prepare(sql) {
    let params = [];
    return {
      bind(...values) { params = values; return this; },
      async all() {
        calls.push(['all', sql, params]);
        return { results: [] };
      },
      async run() {
        calls.push(['run', sql, params]);
        return { meta: { changes: sql.includes('growth_articles') ? 1 : 0 } };
      },
    };
  },
};

let growthRequest;
const internalToken = 'test-internal-token-32-characters-minimum';
const growthService = {
  async fetch(request) {
    growthRequest = request;
    assert.equal(request.method, 'POST');
    assert.equal(request.headers.get('authorization'), `Bearer ${internalToken}`);
    assert.equal(new URL(request.url).pathname, '/growth/api/internal/cron');
    return Response.json({ ok: true, data: { processed: 2, failed: 0, retried: 0 } });
  },
};

const result = await runGrowthCron({
  GROWTH_DB: db,
  GROWTH: growthService,
  MSDN_WORKER_INTERNAL_TOKEN: internalToken,
});
assert.deepEqual(result, {
  ok: true,
  sent: 0,
  failed: 0,
  articlesPublished: 1,
  growthEngine: { ok: true, processed: 2, failed: 0, retried: 0 },
});
assert.ok(growthRequest, 'le Cron Fondateur doit appeler le Worker Growth');

const campaignSelect = calls.find((call) => call[0] === 'all')[1];
assert.match(campaignSelect, /status='scheduled'/);
assert.match(campaignSelect, /approved_at IS NOT NULL/);
assert.match(campaignSelect, /scheduled_at<=\?/);
const articleUpdate = calls.find((call) => call[0] === 'run' && call[1].includes('growth_articles'))[1];
assert.match(articleUpdate, /status='draft'/);
assert.match(articleUpdate, /approved_at IS NOT NULL/);
assert.match(articleUpdate, /scheduled_at IS NOT NULL/);

const withoutBinding = await runGrowthCron({ GROWTH_DB: db });
assert.equal(withoutBinding.ok, true);
assert.equal(withoutBinding.growthEngine.ok, false);
console.log('Growth cron + service binding safety checks passed');
