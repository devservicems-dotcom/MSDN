// Notifications inter-applications, préférences e-mail et avis vérifiés.
import assert from 'node:assert/strict';
import { createNotificationEventHandler } from '../server/notification-event.js';
import { createNotificationPreferencesHandler } from '../server/notification-preferences.js';
import { cleanReview, createReviewsHandler, publicName, publicReviews } from '../server/reviews.js';

const sent = [];
process.env.MSDN_WORKER_INTERNAL_TOKEN = 'x'.repeat(40);
const handler = createNotificationEventHandler({ verifyIdToken: async (t) => { if (t !== 'user-token') throw new Error('bad'); return { uid: 'userUID1' }; }, getDb: () => ({}), notify: async (_db, uid, n) => { sent.push({ uid, ...n }); return {}; } });
const call = (token, body) => handler(new Request('https://x/fn/notification-event', { method: 'POST', headers: token ? { authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body) }));

assert.equal((await call('', {})).status, 401);
assert.equal((await call('x'.repeat(40), { app: 'MSDN Web Builder', uid: 'memberUID', title: 'T', message: 'M' })).status, 200);
assert.equal(sent.at(-1).uid, 'memberUID');
assert.equal(sent.at(-1).url, '/builder/');
assert.equal((await call('user-token', { app: 'MSDN AI Growth', uid: 'victimUID', title: 'T', message: 'M' })).status, 200);
assert.equal(sent.at(-1).uid, 'userUID1', 'un utilisateur ne peut notifier que lui-même');
assert.equal((await call('user-token', { app: 'MSDN Web Builder', title: 'T', message: 'M' })).status, 403);
assert.equal((await call('wrong', { app: 'MS AI Manager', title: 'T', message: 'M' })).status, 401);

const store = {};
const db = () => ({ ref: (path) => ({ get: async () => ({ val: () => store[path] || null }), update: async (v) => { store[path] = { ...store[path], ...v }; }, set: async (v) => { store[path] = v; } }) });
const prefs = createNotificationPreferencesHandler({ verifyIdToken: async () => ({ uid: 'u1abcde', email_verified: true }), getDb: db });
const pref = async (method, body) => (await prefs(new Request('https://x/fn/notification-preferences', { method, headers: { authorization: 'Bearer t' }, body: body && JSON.stringify(body) }))).json();
assert.equal((await pref('GET')).transactionalEmail, true);
await pref('POST', { transactionalEmail: false });
assert.equal((await pref('GET')).transactionalEmail, false);

assert.ok(cleanReview({ rating: 6, text: 'Très bonne plateforme' }).error);
assert.ok(cleanReview({ rating: 5, text: 'Appelez 90909090 pour gagner' }).error, 'pas de numéros ni de liens');
assert.equal(publicName('Aïcha Moussa Ali'), 'Aïcha M.', 'jamais le nom complet');
let notified = 0;
const reviews = createReviewsHandler({ verifyIdToken: async () => ({ uid: 'u2abcde', email_verified: true }), getDb: db, notifyFounder: async () => { notified++; } });
const post = await reviews(new Request('https://x/fn/reviews', { method: 'POST', headers: { authorization: 'Bearer t' }, body: JSON.stringify({ rating: 4, text: 'Formations utiles et claires.' }) }));
assert.equal(post.status, 200);
assert.equal(store['msdn/v3/platformReviews/u2abcde'].status, 'pending', 'rien n’est publié sans relecture');
assert.equal(notified, 1);
assert.deepEqual(publicReviews({ a: { status: 'pending', rating: 5 } }), { count: 0, average: 0, items: [] });
console.log('Test notifications, préférences et avis vérifiés OK.');
