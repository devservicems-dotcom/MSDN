import assert from 'node:assert/strict';
import { classifyAiReview, DEFAULT_AUTONOMY_CONFIG } from '../server/autonomous-review.js';

assert.equal(classifyAiReview({ decision:'approve', confidence:0.999, checks:[{criterion:'capture',status:'met'}] }), 'approve');
assert.equal(classifyAiReview({ decision:'approve', confidence:0.994, checks:[{criterion:'capture',status:'met'}] }), 'review');
assert.equal(classifyAiReview({ decision:'reject', confidence:0.999, checks:[{criterion:'code absent',status:'not_met'}] }), 'reject');
assert.equal(classifyAiReview({ decision:'reject', confidence:0.999, checks:[{criterion:'capture',status:'not_met'},{criterion:'image floue',status:'unclear'}] }), 'review');
assert.equal(classifyAiReview({ decision:'approve', confidence:0.999, checks:[] }), 'review');
assert.equal(DEFAULT_AUTONOMY_CONFIG.enabled, true);
assert.equal(DEFAULT_AUTONOMY_CONFIG.maxRewardPerTask, 1000);
assert.equal(DEFAULT_AUTONOMY_CONFIG.dailyRewardCap, 5000);
console.log('Autonomous review policy: OK');
