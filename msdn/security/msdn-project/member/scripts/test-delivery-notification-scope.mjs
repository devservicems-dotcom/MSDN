import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { notifyDelivery } from '../server/_delivery-notify.js';

const writes = [];
const db = {
  ref(path) {
    return {
      async transaction(update) { update(null); return { committed: true }; },
      push() { return { key: 'notice_test_123', async set(value) { writes.push({ path: `${path}/notice_test_123`, value }); } }; },
      async set(value) { writes.push({ path, value }); },
      async get() { return { val: () => null }; },
    };
  },
};
const keys = ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT'];
const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
for (const key of keys) delete process.env[key];
try {
  const result = await notifyDelivery(db, 'member_uid_12345', {
    title: 'Nouvelle livraison', message: 'Une mission est disponible.', url: '/shop/?vue=orders',
  });
  assert.equal(result.stored, true);
  assert.equal(writes.length, 1, 'une seule écriture de notification est attendue');
  assert.equal(writes[0].path, 'msdn/v3/delivery/notifications/member_uid_12345/notice_test_123');
  assert.equal(writes[0].value.platform, 'delivery');
  assert.equal(writes[0].value.url, '/livreur/', 'les liens hors Delivery doivent revenir à la page livreur');
  assert.ok(writes.every(row => row.path.startsWith('msdn/v3/delivery/')));
} finally {
  for (const key of keys) {
    if (previous[key] === undefined) delete process.env[key];
    else process.env[key] = previous[key];
  }
}

const worker = await readFile(new URL('../../delivery/src/index.js', import.meta.url), 'utf8');
assert.ok(worker.includes('service-worker-allowed": "/livreur/"'));
assert.ok(worker.includes('parsed.origin===self.location.origin') && worker.includes('parsed.pathname'), 'le clic du push ne valide que les liens internes livreur');
assert.ok(!worker.includes('parsed.pathname.startsWith("/shop/")'), 'les alertes livreur ne sont pas redirigées vers Shop');
console.log('MSDN DELIVERY notification isolation: OK');
