import assert from 'node:assert/strict';
import { memberCorsPolicy } from '../src/cors-policy.js';

const workerUrl = new URL('https://msdn-membres.msdigitalnetwork.workers.dev/fn/health');
const policy = (origin, env = {}) => memberCorsPolicy(
  new Request(workerUrl, { headers: origin === null ? {} : { Origin: origin } }),
  workerUrl,
  env,
);

const sameOrigin = policy('https://msdn-membres.msdigitalnetwork.workers.dev');
assert.equal(sameOrigin.allowed, true);
assert.equal(sameOrigin.headers['access-control-allow-origin'], 'https://msdn-membres.msdigitalnetwork.workers.dev');
assert.equal('access-control-allow-credentials' in sameOrigin.headers, false);

const founderOrigin = policy('https://msdn-fondateur.msdigitalnetwork.workers.dev');
assert.equal(founderOrigin.allowed, true);
assert.equal(founderOrigin.headers['access-control-allow-origin'], 'https://msdn-fondateur.msdigitalnetwork.workers.dev');

assert.equal(policy('https://example-attacker.com').allowed, false);
assert.equal(policy('null').allowed, false);
assert.equal(policy('https://msdn-membres.msdigitalnetwork.workers.dev.attacker.com').allowed, false);
assert.equal(policy('https://msdn-membres.msdigitalnetwork.workers.dev/path').allowed, false);

const custom = policy('https://admin.msdn.example', { MSDN_ALLOWED_ORIGINS: 'https://admin.msdn.example' });
assert.equal(custom.allowed, true);
assert.equal(custom.headers['access-control-allow-origin'], 'https://admin.msdn.example');
assert.equal(policy('http://admin.msdn.example', { MSDN_ALLOWED_ORIGINS: 'http://admin.msdn.example' }).allowed, false);

const serverToServer = policy(null);
assert.equal(serverToServer.allowed, true);
assert.deepEqual(serverToServer.headers, {});

console.log('CORS MSDN : origines officielles autorisées, origines inconnues/refusées, aucune autorisation credential : OK.');
