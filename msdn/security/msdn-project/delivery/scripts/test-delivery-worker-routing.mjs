import assert from 'node:assert/strict';
import worker from '../src/index.js';

let shopRequest = null;
let memberRequest = null;
const env = {
  SHOP: { fetch: async request => { shopRequest = new URL(request.url); return new Response('shop-ok'); } },
  MEMBER: { fetch: async request => { memberRequest = new URL(request.url); return new Response(JSON.stringify({ ok: true }), { headers: { 'content-type': 'application/json' } }); } },
};

let response = await worker.fetch(new Request('https://msdigitalnetwork.site/livreur/'), env);
assert.equal(response.status, 200);
assert.equal(await response.text(), 'shop-ok');
assert.equal(shopRequest.pathname, '/shop/livreur/');

response = await worker.fetch(new Request('https://msdigitalnetwork.site/fn/delivery/push-config'), env);
assert.equal(response.status, 200);
assert.equal(memberRequest.pathname, '/fn/push-config');

response = await worker.fetch(new Request('https://msdigitalnetwork.site/fn/delivery/push-subscribe', { method: 'POST' }), env);
assert.equal(response.status, 200);
assert.equal(memberRequest.pathname, '/fn/push-subscribe');
assert.equal(memberRequest.search, '?scope=delivery');

response = await worker.fetch(new Request('https://msdigitalnetwork.site/fn/delivery/courier/profile'), env);
assert.equal(response.status, 200);
assert.equal(memberRequest.pathname, '/fn/delivery/courier/profile');

response = await worker.fetch(new Request('https://msdigitalnetwork.site/livreur/sw.js'), env);
assert.equal(response.status, 200);
const sw = await response.text();
assert.match(sw, /notificationclick/);
assert.match(sw, /\/livreur\//);

console.log('MSDN Delivery Worker routing: portal, push config, subscription scope and API relay OK.');
