import assert from 'node:assert/strict';
import vm from 'node:vm';
import { growthAdmin } from '../src/growth-admin.js';

const database = {
  prepare(sql) {
    return {
      bind() { return this; },
      async first() {
        if (sql.includes('COUNT(*)')) return { n: 0 };
        if (sql.includes('SUM(count)')) return { n: 0 };
        if (sql.startsWith('SELECT 1 FROM')) return null;
        return null;
      },
      async all() { if (sql.startsWith('PRAGMA table_info(growth_articles)')) return { results: ['approved_at','scheduled_at','last_error'].map(name => ({ name })) }; if (sql.startsWith('PRAGMA table_info(growth_social_campaigns)')) return { results: ['approved_at','scheduled_at','sent_at','telegram_message_id','last_error','updated_at'].map(name => ({ name })) }; return { results: [] }; },
      async run() { return { meta: { changes: 1 } }; }
    };
  }
};

const env = {
  GROWTH_ADMIN_PASSWORD: 'test-password-strong',
  GROWTH_SESSION_SECRET: 'test-session-secret-with-at-least-32-characters',
  GROWTH_DB: database
};

const html = await growthAdmin(new Request('https://example.test/fondateur/croissance/'), env, new URL('https://example.test/fondateur/croissance/'));
assert.equal(html.status, 200, 'trailing slash route should serve the Growth Engine');
const page = await html.text();
assert.match(page, /connection-status/, 'page should show configuration diagnostics');
assert.match(page, /#app\[hidden\]/, 'hidden dashboard must stay hidden on desktop');
const inlineScript = page.match(/<script>([\s\S]*?)<\/script>/)?.[1];
assert.ok(inlineScript, 'Growth Engine page should include its client script');
new vm.Script(inlineScript);

const health = await growthAdmin(new Request('https://example.test/fondateur/api/growth/health'), env, new URL('https://example.test/fondateur/api/growth/health'));
assert.equal(health.status, 200);
const healthJson = await health.json();
assert.equal(healthJson.ok, true);
assert.deepEqual(healthJson.missing, []);
assert.equal(healthJson.columns.social.includes('telegram_message_id'), true);

const missing = await growthAdmin(new Request('https://example.test/fondateur/api/growth/health'), {}, new URL('https://example.test/fondateur/api/growth/health'));
const missingJson = await missing.json();
assert.equal(missingJson.ok, false);
assert.ok(missingJson.missing.some(x => /connexion sécurisée/.test(x)), 'secret de session signalé sans exposer le nom de la variable');
assert.ok(missingJson.optional.some(x => /compte Fondateur reste disponible/.test(x)), 'the separate password is optional');

// Founder account sign-in: a verified founder token opens a session, without the separate password.
const founderEnv = { GROWTH_SESSION_SECRET: env.GROWTH_SESSION_SECRET, GROWTH_DB: database };
const loginUrl = new URL('https://example.test/fondateur/api/growth/login');
const tokenLogin = (idToken, verifyFounder) => growthAdmin(new Request(loginUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ idToken }) }), founderEnv, loginUrl, { verifyFounder });
const founderOk = await tokenLogin('founder-token', async (token) => token === 'founder-token');
assert.equal(founderOk.status, 200, 'the founder account opens the Growth Engine');
const founderCookie = founderOk.headers.get('set-cookie');
assert.match(founderCookie, /HttpOnly/);
const founderList = await growthAdmin(new Request('https://example.test/fondateur/api/growth/list', { headers: { cookie: founderCookie.split(';')[0] } }), founderEnv, new URL('https://example.test/fondateur/api/growth/list'));
assert.equal(founderList.status, 200, 'the founder session reads the dashboard without GROWTH_ADMIN_PASSWORD');
const memberDenied = await tokenLogin('member-token', async () => false);
assert.equal(memberDenied.status, 403, 'an account without founder access is refused');
assert.equal(memberDenied.headers.get('set-cookie'), null);
const badToken = await tokenLogin('expired', async () => { throw Object.assign(new Error('x'), { statusCode: 401 }); });
assert.equal(badToken.status, 401, 'an invalid token is refused');
const noPassword = await growthAdmin(new Request(loginUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: undefined }) }), founderEnv, loginUrl);
assert.equal(noPassword.status, 401, 'no password login when the password secret is absent');
assert.match(page, /founderForm/, 'the page offers the founder account sign-in');
const moduleScript = page.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1];
assert.ok(moduleScript && moduleScript.includes('signInWithEmailAndPassword'), 'founder sign-in script is served');

const login = await growthAdmin(new Request('https://example.test/fondateur/api/growth/login', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: env.GROWTH_ADMIN_PASSWORD })
}), env, new URL('https://example.test/fondateur/api/growth/login'));
assert.equal(login.status, 200, 'valid credentials should create a session');
const cookie = login.headers.get('set-cookie');
assert.match(cookie, /HttpOnly/);
assert.match(cookie, /Path=\/fondateur\//);

const list = await growthAdmin(new Request('https://example.test/fondateur/api/growth/list', { headers: { cookie: cookie.split(';')[0] } }), env, new URL('https://example.test/fondateur/api/growth/list'));
assert.equal(list.status, 200, 'session cookie should authorize dashboard data');
const listJson = await list.json();
assert.equal(listJson.published, 0);

const wrongLogin = await growthAdmin(new Request('https://example.test/fondateur/api/growth/login', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: 'wrong' })
}), env, new URL('https://example.test/fondateur/api/growth/login'));
assert.equal(wrongLogin.status, 401);

console.log('Growth Engine login/health tests: 6 assertions groups passed.');
